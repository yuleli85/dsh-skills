#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
文案机械门禁（0 算力、0 API）：只判能被程序验证的结构与形态，30 分。
主观 70 分由 LLM 按 references/文案评分量表.md 打分，本脚本会打印空白评分卡。

用法:
  python score_script.py --file 文案.md --duration 15
  python score_script.py --file 文案.md --duration 60 --cps 5.4
  python score_script.py --text "别再凭感觉拍短视频了。..." --duration 15 --json
  python score_script.py --file 文案.md --duration 15 --report gate_report.md

退出码:
  0 = 机械满分 30/30 且无否决项 → 方可进入 LLM 主观评分
  1 = 机械不足或命中否决项 → 立即终止视频生产（不得先出片后改稿）
  2 = 输入/参数错误

纪律:
  - 本脚本不打总分、不判断"爆款"，只给证据与扣分条目。
  - 机械 30 分不满，说明结构本身不合格，连主观评分都不必花 token。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass

CPS_DEFAULT = 5.5          # 中文口播实测语速：字/秒（5.2–5.6 之间按题材浮动）

HOOK_GRAB = ["别再", "不要", "错了", "真相", "其实", "骗", "以为", "没人告诉你", "残酷",
             "亏", "损失", "白干", "废掉", "被裁", "来不及", "来不及了", "反了", "搞反"]
IDENTITY = ["老板", "打工人", "上班族", "学生", "新手", "宝妈", "工程师", "程序员",
            "老师", "创业者", "设计师", "运营", "产品经理", "自由职业"]
PREFILL = ["大家好", "我是", "今天我们来", "今天聊聊", "这一期", "这期", "首先", "接下来",
           "话不多说", "直接开始", "大家好我是"]
JARGON = ["赋能", "闭环", "抓手", "链路", "颗粒度", "底层逻辑", "生态位", "组合拳",
          "顶层设计", "价值锚点", "方法论沉淀", "熵增", "破局点"]
ABSOLUTE = ["100%", "百分之百", "绝对", "保证", "稳赚", "必赚", "永久有效", "万能",
            "毫无疑问", "第一名", "最好的", "天花板"]
ACTION = ["去做", "今晚", "明天", "现在", "立刻", "马上", "试试", "写下", "写下来",
          "检查", "打开", "关掉", "删掉", "换成", "记住", "收藏", "照着", "用这个",
          "第一步", "拿去", "照做"]
MARKERS = ["第一点", "第二点", "第三点", "第一条", "第二条", "其一", "其二", "其三",
           "首先", "其次", "再次", "另外", "另一方面", "再看", "最后一点", "论点"]
ARG_MARK_RE = re.compile(
    r"(?:^|\s)(?:第[一二三四五六七八九十]\s*[点条]|其[一二三四五六]|首先|其次|再次|另外|另一方面|再看|还有|最后一点)[，,、:：]?")
SEG_KEYS = {
    "hook": ["钩子", "开头", "前3秒", "前 3 秒", "hook", "引入"],
    "args": ["论点", "拆解", "拆分", "展开", "正文", "arguments", "论证"],
    "end": ["总述", "应用", "结尾", "落点", "总结", "行动", "收尾", "conclusion"],
}


# ---------- 文本清洗 ----------
META_PREFIX = re.compile(r"^(来源|策略|说明|备注|时长|字数|定位|目标|用途|注意|导出|版本)\s*[:：]")
TIME_TOKEN = re.compile(r"^\s*\d+(\.\d+)?\s*[-–~至]\s*\d+(\.\d+)?\s*s?\s*$|^\s*\d{1,2}:\d{2}\s*$")
TITLE_LIKE = re.compile(r"(脚本|分镜|标题|口播稿|文案|指南|storyboard|script|CUES)", re.I)
CUE_ID = re.compile(r"^c\d+\s+", re.I)


def _is_separator(cells: list[str]) -> bool:
    return all(c == "" or re.fullmatch(r":?-{2,}:?", c) for c in cells)


def _parse_table(block: list[str]) -> str:
    """从 markdown 表格里只取口播/台词列，避免画面/字幕列污染文案。"""
    rows = []
    for line in block:
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if _is_separator(cells):
            continue
        rows.append(cells)
    if not rows:
        return ""
    header = rows[0]
    col = None
    for k, h in enumerate(header):
        if any(w in h for w in ("口播", "台词", "旁白", "文案", "解说", "念白")):
            col = k
            break
    looks_header = any(any(w in h for w in ("时间", "画面", "字幕", "口播", "台词", "备注")) for h in header)
    body = rows[1:] if (col is not None or looks_header) else rows
    parts = []
    for cells in body:
        if col is not None and col < len(cells):
            txt = cells[col]
        else:
            txt = " ".join(c for c in cells if not TIME_TOKEN.match(c))
        txt = TIME_TOKEN.sub("", txt).strip()
        if txt:
            parts.append(txt)
    return " ".join(parts)


def clean_lines(raw: str) -> str:
    lines = raw.splitlines()
    out: list[str] = []
    fence = False
    i = 0
    while i < len(lines):
        s = lines[i].strip()

        if s.startswith("```"):
            fence = not fence
            i += 1
            continue
        if fence:
            i += 1
            continue

        if s.startswith("|"):
            block = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                block.append(lines[i])
                i += 1
            parsed = _parse_table(block)
            if parsed:
                out.append(parsed)
            continue

        i += 1
        if not s:
            out.append("")
            continue
        was_heading = s.startswith("#")
        s = re.sub(r"^#{1,6}\s*", "", s)
        s = re.sub(r"^>\s*", "", s).strip()
        if was_heading and (TITLE_LIKE.search(s) or "《" in s):
            continue
        if META_PREFIX.match(s):
            continue
        if TIME_TOKEN.match(s):
            continue
        s = CUE_ID.sub("", s)
        s = re.sub(r"^[-*+]\s+", "", s)
        s = re.sub(r"^\d+[.)、]\s*", "", s)
        if s:
            out.append(s)
    text = "\n".join(out)
    return dedupe(text)


def dedupe(text: str, threshold: float = 0.85) -> str:
    """去掉重复内容（CUES 复述段、复读行）：逐句去重、保留行结构（段落标记不能丢）。"""
    kept_lines: list[str] = []
    kept_grams: list[set[str]] = []
    for line in text.splitlines():
        if not line.strip():
            continue
        sents = []
        for s in split_sentences(line):
            g = bigrams(s) if n_chars(s) >= 8 else set()
            if g and any((len(g & k) / max(1, min(len(g), len(k)))) >= threshold for k in kept_grams):
                continue
            sents.append(s)
            if g:
                kept_grams.append(g)
        if sents:
            kept_lines.append("".join(sents))
    return "\n".join(kept_lines)


def split_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[。！？!?；;])|\n+", text)
    return [p.strip(" \t，,、") for p in parts if p and p.strip(" \t，,、")]


def n_chars(s: str) -> int:
    return len(re.findall(r"[\u4e00-\u9fff0-9A-Za-z]", s))


def detect_segments(text: str) -> dict:
    """优先按用户显式段落标记切分，否则按"首2句/中间/末2句"退化切分。"""
    segs = {"hook": "", "args": "", "end": "", "explicit": False}
    found = {k: [] for k in segs if k != "explicit"}
    lines = text.splitlines()
    cur = None
    for line in lines:
        s = line.strip()
        if not s:
            continue
        head = re.match(r"^[【\[]?\s*([^】\]]{1,12})\s*[】\]]?\s*[:：]?\s*(.*)$", s)
        if head:
            label, rest = head.group(1), head.group(2)
            for key, words in SEG_KEYS.items():
                if any(w in label for w in words) and len(label) <= 12:
                    cur = key
                    segs["explicit"] = True
                    if rest:
                        found[key].append(rest)
                    break
            else:
                if cur:
                    found[cur].append(s)
                continue
            continue
        if cur:
            found[cur].append(s)

    if segs["explicit"] and any(found.values()):
        hs = split_sentences(" ".join(found["hook"]))
        segs["hook"] = "".join(hs[:2] if len(hs) > 1 and n_chars(hs[0]) < 8 else hs[:1]) if hs else ""
        segs["args"] = " ".join(found["args"]).strip()
        es = split_sentences(" ".join(found["end"]))
        segs["end"] = "".join(es[-2:]) if es else ""
        return segs

    # 退化：按自然段；短片取首 1 句 / 末 1 句，长片取首末 2 句
    paras = [p.strip() for p in re.split(r"\n{2,}|\n", text) if p.strip()]
    flat = " ".join(paras)
    sents = split_sentences(flat)
    span = 1 if len(sents) <= 6 else 2
    if len(sents) >= 3:
        segs["hook"] = "".join(sents[:span])
        segs["end"] = "".join(sents[-span:])
        segs["args"] = "".join(sents[span:-span]) if len(sents) > 2 * span else ""
    elif sents:
        segs["hook"] = sents[0]
        segs["end"] = sents[-1]
        segs["args"] = "".join(sents[1:-1])
    return segs


# ---------- 各维度判定 ----------
def hit(s: str, words: list[str]) -> list[str]:
    return [w for w in words if w in s]


def sentence_stats(text: str) -> tuple[float, int]:
    sents = split_sentences(text)
    lens = [n_chars(s) for s in sents] or [0]
    return (sum(lens) / len(lens), max(lens))


def bigrams(s: str) -> set[str]:
    s = re.sub(r"[^\u4e00-\u9fff]", "", s)
    return {s[i:i + 2] for i in range(len(s) - 1)} or {s}


def jaccard(a: str, b: str) -> float:
    A, B = bigrams(a), bigrams(b)
    return len(A & B) / len(A | B) if A and B else 0.0


def split_arguments(args: str) -> list[str]:
    """论点切分：先按显式标记词，再按自然段，最后按句子两两成块（最多 4 块）。"""
    if not args:
        return []
    parts = [p.strip() for p in ARG_MARK_RE.split(args) if n_chars(p.strip()) >= 8]
    if len(parts) >= 2:
        return parts
    paras = [p.strip() for p in re.split(r"\n{2,}", args) if n_chars(p) >= 8]
    if len(paras) >= 2:
        return paras
    sents = [s for s in split_sentences(args) if n_chars(s) >= 6]
    if len(sents) >= 4:
        chunks = ["".join(sents[i:i + 2]) for i in range(0, len(sents), 2)]
        return [c for c in chunks if n_chars(c) >= 8][:4]
    return [args] if n_chars(args) >= 8 else []


def audit(text: str, duration: float | None, cps: float) -> dict:
    segs = detect_segments(text)
    hook, args, end = segs["hook"], segs["args"], segs["end"]
    full = text.replace("\n", " ")
    total_chars = n_chars(full)
    est = round(total_chars / cps, 2) if cps > 0 else 0.0
    items, vetoes, suggestions = [], [], []

    def add(name: str, score: int, full_score: int, detail: str):
        items.append({"name": name, "score": score, "full": full_score, "detail": detail})

    # 1) 结构完整 10
    hook_chars = n_chars(hook)
    add("结构·钩子段存在", 4 if hook_chars >= 8 else 0, 4,
        f"钩子段 {hook_chars} 字" if hook_chars else "未识别到钩子段")
    arglist = split_arguments(args)
    add("结构·论点区存在", 4 if len(arglist) >= 2 else (2 if arglist else 0), 4,
        f"识别到 {len(arglist)} 个论点块")
    end_chars = n_chars(end)
    add("结构·总述应用段存在", 2 if end_chars >= 8 else 0, 2,
        f"结尾段 {end_chars} 字" if end_chars else "未识别到结尾段")

    # 2) 钩子质量 8
    hook16 = hook[:16]
    grabs = hit(hook, HOOK_GRAB)
    nums = re.findall(r"\d", hook)
    q = "？" in hook or "?" in hook
    ids = hit(hook, IDENTITY)
    g_score = 3 if (grabs or nums or q or ids) else 0
    add("钩子·含抓手（冲突/数字/问句/身份）", g_score, 3,
        f"命中: {', '.join(grabs[:3]) or ('数字' if nums else '') or ('问句' if q else '') or ('身份:' + ','.join(ids[:2]) if ids else '无')}")
    first_sent = split_sentences(hook)[0] if split_sentences(hook) else ""
    add("钩子·首句 ≤20 字", 2 if 0 < n_chars(first_sent) <= 20 else 0, 2,
        f"首句 {n_chars(first_sent)} 字：{first_sent[:24]}")
    pre = hit(hook, PREFILL)
    add("钩子·无铺垫开场", 2 if not pre else 0, 2,
        "开场即观点" if not pre else f"命中铺垫词: {', '.join(pre[:3])}")
    add("钩子·前16字有具体信息", 1 if (nums or ids or hit(hook16, IDENTITY + HOOK_GRAB)) else 0, 1,
        f"前16字：{hook16}")

    # 3) 论点拆分 6
    add("论点·数量 2–4 个", 2 if 2 <= len(arglist) <= 4 else 0, 2, f"实际 {len(arglist)} 个")
    marked = sum(1 for a in arglist if hit(a, MARKERS) or n_chars(a) >= 10)
    add("论点·各有独立内容", 2 if arglist and marked == len(arglist) else (1 if marked else 0), 2,
        f"{marked}/{len(arglist)} 个论点内容独立")
    dup = 0.0
    for i in range(len(arglist)):
        for j in range(i + 1, len(arglist)):
            dup = max(dup, jaccard(arglist[i], arglist[j]))
    add("论点·互不重复", 2 if arglist and dup < 0.5 else 0, 2, f"最高重合度 {dup:.2f}（<0.50 合格）")

    # 4) 落点可执行 4
    acts = hit(end, ACTION)
    add("落点·含行动动词", 2 if acts else 0, 2, f"命中: {', '.join(acts[:4]) or '无'}")
    obj = bool(re.search(r"(今天|明天|这周|本周|现在|第一步|今晚)", end)) or hit(end, IDENTITY)
    add("落点·含具体场景/对象", 2 if obj else 0, 2, "含时间/对象" if obj else "缺时间或对象，落点悬空")

    # 5) 口语化 2
    avg, longest = sentence_stats(full)
    add("语言·平均句长 ≤22 字", 1 if 0 < avg <= 22 else 0, 1, f"平均 {avg:.1f} 字 / 最长 {longest} 字")
    jg = hit(full, JARGON)
    add("语言·无黑话套话", 1 if not jg else 0, 1, f"命中: {', '.join(jg[:4]) or '无'}")

    # 否决项
    if len(arglist) < 2:
        vetoes.append("V1 论点不足 2 个：观点没有拆分，只是单点输出")
    if not acts:
        vetoes.append("V2 无应用落点：观众看完不知道下一步做什么")
    if len(jg) >= 2:
        vetoes.append(f"V3 黑话套话 ≥2 次：{', '.join(jg[:5])}（说人话失败）")
    abs_hit = hit(full, ABSOLUTE)
    if abs_hit:
        vetoes.append(f"V4 绝对化表述：{', '.join(abs_hit[:4])}（平台合规+可信度双风险）")
    if duration and est > duration * 1.2:
        vetoes.append(f"V5 时长超标：估算 {est}s > 目标 {duration}s ×1.2（口播念不完）")
    if duration and est < duration * 0.6:
        vetoes.append(f"V5 时长不足：估算 {est}s < 目标 {duration}s ×0.6（信息量不足）")
    if not hook_chars:
        vetoes.append("V6 无钩子段：前 3 秒没有观点")

    score = sum(i["score"] for i in items)
    full_score = sum(i["full"] for i in items)

    # 改写建议：得分率最低的 3 项
    weak = sorted(items, key=lambda i: (i["score"] / i["full"] if i["full"] else 1))[:3]
    for w in weak:
        if w["score"] < w["full"]:
            suggestions.append(f"{w['name']}：{w['detail']} → 需改写")

    return {
        "segments_found": {"explicit": segs["explicit"], "hook": hook[:80], "args": args[:120], "end": end[:80]},
        "chars": total_chars,
        "est_seconds": est,
        "target_seconds": duration,
        "items": items,
        "mech_score": score,
        "mech_full": full_score,
        "mech_pass": score == full_score,
        "vetoes": vetoes,
        "gate": "MECH_PASS" if (score == full_score and not vetoes) else "MECH_FAIL",
        "suggestions": suggestions,
        "boundary": "机械 30 分只判结构与形态，不代表内容好看；主观 70 分必须另按量表由 LLM 冷读打分。",
    }


SUBJECTIVE_CARD = [
    ("共鸣力（这台词像不像观众自己）", 20,
     "必须引用观众真实处境；无身份/场景代入 ≤12；只有结论没有处境 ≤10"),
    ("观点锐度（敢不敢有立场）", 12,
     "观点可被反对才叫观点；四平八稳/两面讨好 ≤6；含'看情况'式免责 ≤4"),
    ("论点可信度（有没有证据）", 14,
     "每个论点要有数字/案例/亲历；纯推理无证据 ≤8；编造数据=0 且整体 FAIL"),
    ("论点递进（是不是层层推进）", 10,
     "并列即重复 ≤6；互相能替换 ≤4；后一个论点必须依赖前一个"),
    ("语言节奏（说不说人话）", 8,
     "书面语/长定语 ≤5；念不顺、断句难 ≤4；黑话出现 =0"),
    ("总述与应用（能不能立刻做）", 6,
     "只有口号无动作 ≤3；动作不可当天执行 ≤4"),
]


def print_card(res: dict) -> None:
    print("=" * 72)
    print("文案门禁 — 机械 30 分（0 算力）")
    print("=" * 72)
    for i in res["items"]:
        flag = "PASS" if i["score"] == i["full"] else "FAIL"
        print(f"  [{flag}] {i['name']:<26} {i['score']}/{i['full']}  {i['detail']}")
    print("-" * 72)
    print(f"  机械得分: {res['mech_score']}/{res['mech_full']}   预估时长: {res['est_seconds']}s"
          + (f"（目标 {res['target_seconds']}s）" if res["target_seconds"] else ""))
    if res["vetoes"]:
        print("  一票否决:")
        for v in res["vetoes"]:
            print(f"    ✗ {v}")
    print(f"  判定: {res['gate']}")
    if res["suggestions"]:
        print("  最低三项:")
        for s in res["suggestions"]:
            print(f"    - {s}")
    print("-" * 72)
    print("主观 70 分评分卡（必须逐项先写扣分理由，再给分；满分需说明为何无法再扣）")
    for name, full, rule in SUBJECTIVE_CARD:
        print(f"  [ ] {name:<30} __/{full}   扣分口径：{rule}")
    print("  合格线: 机械 30/30 + 主观 ≥68/70 + 否决项 0 → 总分 ≥98 才允许生产视频")
    print("=" * 72)


def main() -> int:
    ap = argparse.ArgumentParser(description="视频文案机械门禁（30 分，0 算力）")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--file", help="文案文件（md/txt，utf-8）")
    src.add_argument("--text", help="直接给文案字符串")
    ap.add_argument("--duration", type=float, default=None, help="目标成片时长（秒），如 15 / 60 / 180")
    ap.add_argument("--cps", type=float, default=CPS_DEFAULT, help=f"口播语速 字/秒（默认 {CPS_DEFAULT}）")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--report", help="把结果写成 markdown 报告骨架")
    args = ap.parse_args()

    if args.file:
        p = Path(args.file)
        if not p.exists():
            print(f"[ERR] 文件不存在: {p}", file=sys.stderr)
            return 2
        raw = p.read_text(encoding="utf-8", errors="replace")
    else:
        raw = args.text

    text = clean_lines(raw)
    if n_chars(text) < 20:
        print("[ERR] 文案过短（<20 有效字），无法审查", file=sys.stderr)
        return 2

    res = audit(text, args.duration, args.cps)

    if args.report:
        rp = Path(args.report)
        lines = ["# 文案门禁报告", "",
                 f"- 机械得分：**{res['mech_score']}/{res['mech_full']}**",
                 f"- 判定：**{res['gate']}**",
                 f"- 有效字数：{res['chars']}，预估口播 {res['est_seconds']}s"
                 + (f"（目标 {res['target_seconds']}s）" if res["target_seconds"] else ""), "",
                 "## 机械项", "", "| 项 | 得分 | 证据 |", "|---|---|---|"]
        for i in res["items"]:
            lines.append(f"| {i['name']} | {i['score']}/{i['full']} | {i['detail']} |")
        if res["vetoes"]:
            lines += ["", "## 一票否决", ""] + [f"- ✗ {v}" for v in res["vetoes"]]
        lines += ["", "## 主观 70 分（待填）", "", "| 维度 | 扣分理由 | 得分 |", "|---|---|---|"]
        for name, full, rule in SUBJECTIVE_CARD:
            lines.append(f"| {name} | {rule} | __/{full} |")
        lines += ["", "## 结论", "", "- 总分 = 机械 + 主观 = __/100",
                  "- ≥98 且否决 0 → 允许生产；否则**立即终止视频生产**", ""]
        rp.write_text("\n".join(lines), encoding="utf-8")
        print(f"[报告] {rp}")

    if args.json:
        print(json.dumps(res, ensure_ascii=False, indent=2))
    else:
        print_card(res)

    return 0 if res["gate"] == "MECH_PASS" else 1


if __name__ == "__main__":
    sys.exit(main())

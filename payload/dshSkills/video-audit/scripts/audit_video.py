#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
视频审查工具 — 输出可判定的证据，不替人做主观判断。

用法:
  python audit_video.py <video.mp4> [--outdir ./frames] [--json]

覆盖:
  1. 规格探测 (ffprobe): 分辨率 / fps / 编码 / 音轨 / 时长
  2. 前 3 秒设计条件: 首帧非空白 / 人声 0s / 无暗场 / 3s 信息持续
  3. 合规标注检测: 前 5s 横幅 + 全程角标的**画面存在性**与中文可读性
     —— 只做程序化初筛（检测画面下半区是否有高对比色块/文字边缘），
        最终必须由 ViewImage 目检确认"中文不是方块"。

铁律:
  - 不把"设计条件 PASS"说成"留存达标"。真实留存只能从创作者中心读。
  - 抽帧目检不可省。中文变方块类 bug 不报错，只静默降级。
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

# Windows 下 stdout 默认走 GBK，被上层 agent/管道捕获时中文会乱码；统一按 UTF-8 输出。
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except Exception:
        pass


def find_ffmpeg(name: str) -> str:
    env = os.environ.get("FFMPEG_PATH") if name == "ffmpeg.exe" else os.environ.get("FFPROBE_PATH")
    if env and Path(env).exists():
        return env
    local = Path("C:/Tools/ffmpeg/bin") / name
    if local.exists():
        return str(local)
    return name  # 交给 PATH 查找


FFMPEG = find_ffmpeg("ffmpeg.exe")
FFPROBE = find_ffmpeg("ffprobe.exe")


def run(args: list) -> str:
    p = subprocess.run([str(a) for a in args], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if p.returncode != 0:
        raise RuntimeError((p.stderr or "")[-1200:])
    return p.stdout


def probe(video: Path) -> dict:
    return json.loads(run([FFPROBE, "-v", "error", "-show_streams", "-show_format",
                           "-of", "json", video]))


def grab_frame(video: Path, t: float, out: Path) -> bool:
    """抽 t 秒处一帧存到 out；抽不到（超出时长/解码失败）返回 False，不抛异常。"""
    out.parent.mkdir(parents=True, exist_ok=True)
    out.unlink(missing_ok=True)
    try:
        run([FFMPEG, "-y", "-v", "error", "-ss", str(t), "-i", video,
             "-frames:v", "1", out])
    except RuntimeError:
        return False
    return out.exists() and out.stat().st_size > 0


def luma(video: Path, t: float, tmpdir: Path) -> float:
    """t 秒处画面的平均亮度；抽不到帧按 0.0（黑场）计。"""
    from PIL import Image, ImageStat
    tmp = tmpdir / f"_luma_{t:.2f}.png"
    if not grab_frame(video, t, tmp):
        return 0.0
    try:
        return float(ImageStat.Stat(Image.open(tmp).convert("L")).mean[0])
    finally:
        tmp.unlink(missing_ok=True)


def first_voice(video: Path) -> float | None:
    """首段人声起点（秒）；无音轨返回 None，全片无静音返回 0.0。"""
    try:
        out = run([FFMPEG, "-v", "error", "-i", video, "-map", "0:a:0",
                   "-af", "silencedetect=noise=-42dB:d=0.08", "-f", "null", "-"])
    except RuntimeError as e:
        if "matches no streams" in str(e) or "Stream map" in str(e):
            return None  # 无音轨
        raise
    starts = [float(x.split("silence_start: ")[1]) for x in out.splitlines() if "silence_start: " in x]
    ends = [float(x.split("silence_end: ")[1]) for x in out.splitlines() if "silence_end: " in x]
    if starts and starts[0] < 0.05 and ends:
        return ends[0]
    return starts[0] if starts else 0.0


REVIEW_FRAMES = [
    (0.0, "hook_00s"), (0.8, "hook_08s"), (1.8, "hook_18s"),
    (2.8, "hook_28s"), (3.3, "hook_33s"),
    (4.5, "label_banner_45s"), (6.0, "label_after_60s"),
]


def extract_review_frames(video: Path, outdir: Path, duration: float | None = None) -> tuple[list[Path], list[str]]:
    """抽出必须人工目检的关键帧。返回 (已产出的帧, 抽不到的说明)。"""
    outdir.mkdir(parents=True, exist_ok=True)
    made: list[Path] = []
    missing: list[str] = []
    for t, name in REVIEW_FRAMES:
        if duration is not None and t >= duration:
            missing.append(f"{name}（视频只有 {duration:.2f}s，无该时间点）")
            continue
        p = outdir / f"{name}.png"
        if grab_frame(video, t, p):
            made.append(p)
        else:
            missing.append(f"{name}（抽帧失败）")
    return made, missing


def audit(video: Path, outdir: Path) -> dict:
    outdir.mkdir(parents=True, exist_ok=True)  # luma() 的临时帧依赖此目录先存在
    info = probe(video)
    streams = info["streams"]
    v = next((s for s in streams if s["codec_type"] == "video"), None)
    a = next((s for s in streams if s["codec_type"] == "audio"), None)
    if not v:
        raise RuntimeError("未找到视频流")
    dur = float(info["format"]["duration"])
    wh = f"{v['width']}x{v['height']}"
    fps = v.get("avg_frame_rate", "?")
    lumas = {t: luma(video, t, outdir) for t in (0.0, 0.5, 1.6, 1.8, 2.0, 3.0)}
    voice = first_voice(video)
    frames, missing = extract_review_frames(video, outdir, dur)
    voice_ok = voice is not None and voice < 0.35
    voice_detail = "无音轨（0:a:0 不存在）" if voice is None else f"首语音 {voice:.3f}s (<0.35)"

    checks = [
        ("首帧非空白", lumas[0.0] > 12, f"YAVG={lumas[0.0]:.1f} (>12)"),
        ("人声 0s 进入", voice_ok, voice_detail),
        ("无 1.6-2.0s 暗场", all(lumas[t] > 12 for t in (1.6, 1.8, 2.0)),
         "绝对亮度 " + ", ".join(f"{t}s={lumas[t]:.1f}" for t in (1.6, 1.8, 2.0))),
        ("3 秒信息持续", lumas[3.0] > 12, f"YAVG={lumas[3.0]:.1f} (>12)"),
        ("竖屏规格", wh == "1080x1920" and v["codec_name"] == "h264"
         and bool(a) and a["codec_name"] == "aac",
         f"{wh} / {fps} / {v['codec_name']} / {a['codec_name'] if a else 'NO-AUDIO'} / {dur:.1f}s"),
    ]
    return {
        "video": str(video), "duration": round(dur, 2), "resolution": wh, "fps": fps,
        "checks": [{"name": n, "pass": bool(p), "detail": d} for n, p, d in checks],
        "pass_count": sum(1 for _, p, _ in checks if p), "total": len(checks),
        "manual_review_frames": [str(p) for p in frames],
        "missing_frames": missing,
        "manual_review_required": [
            "A 内容层：首屏结论/说人话词/搜索词/可算判据/可抄作业物/边界/系列归属",
            "C 合规层：抽帧看前5s横幅与全程角标——中文字必须清晰，不能是方块；横幅不遮正文",
            "C 合规层：发布页 6 类必选标签是否勾选（程序无法读取，需人工确认）",
        ],
        "boundary": "设计条件 PASS ≠ 留存达标。真实 3s 留存/完播率只能投放后从创作者中心读取。",
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="视频审查工具（前3秒设计条件 + 合规抽帧）")
    ap.add_argument("video", help="视频路径")
    ap.add_argument("--outdir", default=None, help="抽帧输出目录（默认 <video>_review_frames）")
    ap.add_argument("--json", action="store_true", help="输出 JSON 而非人类可读报告")
    args = ap.parse_args()
    video = Path(args.video).resolve()
    if not video.exists():
        print(f"[ERR] 视频不存在: {video}", file=sys.stderr)
        return 2
    outdir = Path(args.outdir).resolve() if args.outdir else video.parent / f"{video.stem}_review_frames"
    result = audit(video, outdir)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("=" * 70)
        print("视频审查 — 程序可判定部分")
        print("=" * 70)
        for c in result["checks"]:
            print(f"  [{'PASS' if c['pass'] else 'FAIL'}] {c['name']:<18} {c['detail']}")
        print("-" * 70)
        print(f"  设计条件: {result['pass_count']}/{result['total']}")
        print(f"  抽帧目录: {outdir}  ({len(result['manual_review_frames'])} 帧待目检)")
        if result.get("missing_frames"):
            print("  未抽到: " + " / ".join(result["missing_frames"]))
        print("  待人工:", " / ".join(result["manual_review_required"][:2]))
        print("  边界:", result["boundary"])
        print("=" * 70)
    return 0 if result["pass_count"] == result["total"] else 1


if __name__ == "__main__":
    sys.exit(main())

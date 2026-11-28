#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""阶段①：从期数 HTML 里提取指定章节，保留原样式，可选重编号。

比通用版多做的两件事（都是实测踩出来的）：
 1. 同时认 "04 · 算法内核" 和 "第 4 章 · 算法内核" 两种标题格式；
 2. 重编号时同步改写正文里对旧章号的交叉引用（如「下面 4.4 实测」→「下面 2.4 实测」），
    但绝不碰数据值（14.23 / 4.180 / 3.3~4.2 倍 这类）。

用法：
  python extract.py --src in.html --keep 0,4,9 --out out.html [--renumber] [--check-only]
"""
import argparse, re, sys
from lxml import html as lh, etree

WEI = re.compile(r'[\u4e00-\u9fa5]')
CHAPTER_RE = re.compile(
    r'(?:第\s*(?P<cn>\d+)\s*章\s*[·:：\-—]?\s*(?P<ct>.*)'
    r'|(?P<n>\d+)\s*·\s*(?P<t>.*))'
)

# 交叉引用改写规则：只在「明确的章号引用」上下文里替换，避免误伤数据
# (旧章号, 新模式, 替换)
def ref_rules(old, new):
    return [
        (re.compile(rf'下面\s*{old}\.(\d+)\s*实测'), lambda m: f'下面 {new}.{m.group(1)} 实测'),
        (re.compile(rf'(?<![\d.]){old}\.(\d+)\s*是代数'), lambda m: f'{new}.{m.group(1)} 是代数'),
        (re.compile(rf'和\s*{old}\.(\d+)\s*表的'), lambda m: f'和 {new}.{m.group(1)} 表的'),
        (re.compile(rf'是\s*{old}\.(\d+)\s*那条'), lambda m: f'是 {new}.{m.group(1)} 那条'),
        (re.compile(rf'见\s*{old}\.(\d+)'), lambda m: f'见 {new}.{m.group(1)}'),
        (re.compile(rf'(?<![\d.]){old}\.(\d+)\s*节'), lambda m: f'{new}.{m.group(1)} 节'),
    ]


def parse_structure(path):
    tree = lh.parse(path)
    root = tree.getroot()
    body = root.find('body')
    cont = body.find('div') if body is not None and body.find('div') is not None else body
    return tree, root, cont


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--keep', help='原章号，如 0,4,9（对应印刷编号，不是位置序号）')
    ap.add_argument('--out', help='输出文件路径')
    ap.add_argument('--renumber', action='store_true')
    ap.add_argument('--check-only', action='store_true', help='只列出结构，不写文件（此时不需要 --keep/--out）')
    args = ap.parse_args()

    if not args.check_only and (not args.keep or not args.out):
        ap.error('提取模式需要 --keep 和 --out（或只用 --check-only 看结构）')

    keep = [int(t) for t in (args.keep or '').split(',') if t.strip() != '']
    tree, root, cont = parse_structure(args.src)
    sections = list(cont.iter('section'))
    if not sections:
        sys.exit('没有找到 <section> 章节；请先检查文档结构（也许不是 section 分章）')

    chapters, style = {}, {}
    for sec in sections:
        h2 = sec.find('.//h2')
        if h2 is None:
            sys.exit('有 <section> 没有 <h2>；请先检查结构')
        title = ' '.join(h2.text_content().split())
        m = CHAPTER_RE.match(title)
        if not m:
            sys.exit(f'无法解析标题：{title!r}；请检查并扩展 CHAPTER_RE，不要猜')
        num = int(m.group('cn')) if m.group('cn') else int(m.group('n'))
        name = (m.group('ct') if m.group('cn') else m.group('t')) or ''
        chapters.setdefault(num, []).append((sec, h2, name.strip()))
        style[num] = bool(m.group('cn'))

    if args.check_only:
        print(f'section 总数: {len(sections)}')
        for n in sorted(chapters):
            parts = chapters[n]
            name = parts[0][2]
            h3s = []
            for sec, _h2, _t in parts:
                h3s += [' '.join(x.text_content().split()) for x in sec.iter('h3')]
            print(f'  第 {n} 章  {name}  ({len(parts)} 个 section){"  " + str(len(h3s)) + " 个子节" if h3s else ""}')
            for t in h3s:
                print(f'      {t}')
        return

    missing = [n for n in keep if n not in chapters]
    if missing:
        sys.exit(f'文档里没有这些章：{missing}；可用：{sorted(chapters)}')

    # 删掉不要的章
    for num, parts in chapters.items():
        if num not in keep:
            for sec, _h2, _t in parts:
                sec.getparent().remove(sec)

    # 重编号 + 改交叉引用
    ref_changes = 0
    if args.renumber:
        remap = {old: new for new, old in enumerate(keep, start=1)}
        for new_idx, old_num in enumerate(keep, start=1):
            for sec, h2, title in chapters[old_num]:
                # h2 内可能有子元素，先清空再写整段
                for ch in list(h2):
                    h2.remove(ch)
                h2.text = f'第 {new_idx} 章 · {title}'
            if old_num != new_idx:
                rules = ref_rules(old_num, new_idx)
                for sec, _h2, _t in chapters[old_num]:
                    # 子节编号
                    for el in sec.iter():
                        if el.text and re.fullmatch(rf'{old_num}\.\d+', el.text.strip()):
                            el.text = f'{new_idx}.' + el.text.strip().split('.', 1)[1]
                        elif el.tag in ('h3', 'h4') and el.text and el.text.strip().startswith(f'{old_num}.'):
                            el.text = f'{new_idx}.' + el.text.strip().split('.', 1)[1]
                    # 正文交叉引用（text 与 tail 都要看）
                    for el in sec.iter():
                        for attr in ('text', 'tail'):
                            s = getattr(el, attr)
                            if not s:
                                continue
                            orig = s
                            for pat, rep in rules:
                                s = pat.sub(rep, s)
                            if s != orig:
                                ref_changes += 1
                                setattr(el, attr, s)

    out_html = etree.tostring(tree, method='html', encoding='unicode')
    payload = out_html if out_html.lstrip().lower().startswith('<!doctype') else '<!DOCTYPE html>\n' + out_html
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write(payload)

    # 自检
    _t2, _r2, c2 = parse_structure(args.out)
    kept = list(c2.iter('section'))
    expected = sum(len(chapters[n]) for n in keep)
    print(f'保留 {len(kept)} 个 section（预期 {expected}）:')
    for sec in kept:
        h2 = sec.find('.//h2')
        print('  ', ' '.join(h2.text_content().split()))
        for h3 in sec.iter('h3'):
            print('      ', ' '.join(h3.text_content().split()))
    if ref_changes:
        print(f'\n正文交叉引用改写 {ref_changes} 处')
    if len(kept) != expected:
        sys.exit('自检失败：section 数量不符')
    print('自检通过 →', args.out)


if __name__ == '__main__':
    main()

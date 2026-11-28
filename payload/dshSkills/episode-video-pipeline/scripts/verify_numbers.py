# -*- coding: utf-8 -*-
"""阶段②-1：数字核验脚手架。

文档里标「实测」的数字，必须自己重跑一遍再放进视频 —— 两期实测都踩过：
  · 第06期：全部吻合，可直接用；
  · 第07期：9 项里 8 项吻合，1 项（整体平移偏差）换种子就变，不可复现 → 必须换表述。

用法：把下面 compute() 改成本期要验的式子，然后 `python verify_numbers.py`。
      输出里每行标注「吻合 / 不符 / 种子不稳定」，据此决定视频里能不能用。
"""
import numpy as np

# ============================================================ 配置
SEEDS = range(40)   # 多种子扫描，用来识别「不可复现」的数字


def compute(seed, **kw):
    """计算本期的所有待验数字，返回 {名称: 值}。按需改写。"""
    d = kw.get('d', 64)
    rng = np.random.default_rng(seed)
    Wq = rng.normal(scale=1.0 / np.sqrt(d), size=(d, d))
    Wk = rng.normal(scale=1.0 / np.sqrt(d), size=(d, d))
    x = rng.normal(size=d); x /= np.linalg.norm(x)
    out = {}
    out['demo_norm'] = float(np.linalg.norm(Wq @ x))
    return out


# 文档声称值（填进来就能自动比对）
CLAIMS = {
    # 'demo_norm': 1.0,
}


def main():
    print('=== 单次运行（seed=7）===')
    one = compute(7)
    for k, v in one.items():
        claim = CLAIMS.get(k)
        judge = ''
        if claim is not None:
            if claim == 0:
                judge = '吻合' if abs(v) < 1e-12 else '不符'
            else:
                rel = abs(v - claim) / abs(claim)
                judge = '吻合' if rel < 0.05 else ('接近(±20%)' if rel < 0.2 else f'不符(差{rel*100:.0f}%)')
        print(f'  {k:<28} {v:<14.6g} 文档={claim} {judge}')

    print(f'\n=== 多种子稳定性（{len(list(SEEDS))} 个种子）===')
    keys = list(compute(7).keys())
    for k in keys:
        vals = np.array([compute(s)[k] for s in SEEDS])
        cv = vals.std() / (abs(vals.mean()) + 1e-30)
        if cv > 0.15:
            flag = '★ 不可复现（换种子就变，视频里别用具体值）'
        elif cv > 0.03:
            flag = '有波动（建议用区间或均值表述）'
        else:
            flag = '稳定'
        print(f'  {k:<28} 均值{vals.mean():<12.6g} 范围[{vals.min():.6g}, {vals.max():.6g}] CV={cv:.2f}  {flag}')


if __name__ == '__main__':
    main()

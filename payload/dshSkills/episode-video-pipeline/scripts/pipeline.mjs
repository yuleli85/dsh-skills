// 编排：一条命令跑完整个生产链
// 用法:
//   node pipeline.mjs init            # 建工程目录 + 复制脚本模板
//   node pipeline.mjs cues            # ① 文案 → TTS → 时长
//   node pipeline.mjs audio           # ② 变声/混音 + 时间轴
//   node pipeline.mjs preview 12      # ③ 预览单帧
//   node pipeline.mjs render          # ④ 逐帧渲染
//   node pipeline.mjs mux             # ⑤ 合成成片
//   node pipeline.mjs cover           # ⑥ 封面
//   node pipeline.mjs qc              # ⑦ 核验
//   node pipeline.mjs all             # 全流程（不含 preview）
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');

function run(cmd, args, cwd = process.cwd()) {
  console.log(`\n>>> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd });
}

const step = process.argv[2];
if (!step) {
  console.log('用法: node pipeline.mjs <init|cues|audio|preview|render|mux|cover|qc|all>');
  process.exit(1);
}

const S = (n) => path.join('scripts', n);

switch (step) {
  case 'init': {
    fs.mkdirSync('build/cues', { recursive: true });
    fs.mkdirSync('out', { recursive: true });
    fs.mkdirSync('scripts', { recursive: true });
    for (const f of ['episode.config.mjs', 'engine.mjs', 'gen_cues.mjs', 'audio.mjs', 'render.mjs', 'mux.mjs', 'cover.mjs', 'qc.mjs']) {
      const dst = path.join('scripts', f);
      if (!fs.existsSync(dst)) {
        fs.copyFileSync(path.join(SKILL, 'scripts', f), dst);
        console.log('  复制', f);
      } else {
        console.log('  已存在，跳过', f);
      }
    }
    console.log('\n工程初始化完成。接下来：');
    console.log('  1) 编辑 scripts/gen_cues.mjs 里的 CUES（文案 + 字幕卡点）');
    console.log('  2) 编辑 scripts/render.mjs 里的场景函数');
    console.log('  3) node pipeline.mjs cues → audio → render → mux → cover → qc');
    break;
  }
  case 'cues': run('node', [S('gen_cues.mjs')]); break;
  case 'audio': run('node', [S('audio.mjs')]); break;
  case 'preview': {
    const t = process.argv[3] || '1';
    run('node', [S('render.mjs'), '--png', t, `build/preview_${t}.png`]);
    break;
  }
  case 'render': run('node', [S('render.mjs')]); break;
  case 'mux': run('node', [S('mux.mjs')]); break;
  case 'cover': run('node', [S('cover.mjs')]); break;
  case 'qc': run('node', [S('qc.mjs')]); break;
  case 'all': {
    for (const s of ['cues', 'audio', 'render', 'mux', 'cover', 'qc']) {
      run('node', [S(`${s === 'cues' ? 'gen_cues' : s}.mjs`)]);
    }
    break;
  }
  default:
    console.error('未知步骤:', step);
    process.exit(1);
}

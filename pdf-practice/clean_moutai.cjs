// 清洗茅台年报抽取文本：删除每页的运行页眉 / 页码 / 分页符，产出 moutai2024.clean.txt
// 病根：PDF 抽取文本每页都带 “贵州茅台酒股份有限公司 2024 年年度报告” + “N / 143” + “-- N of 143 --”，
//       共 143 页 → 143×3 行；它们会让检索把“封面/页脚”当成最相关块。
// 用法：node clean_moutai.cjs
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'moutai2024.txt');
const OUT = path.join(__dirname, 'moutai2024.clean.txt');

const DROP = [
  /^贵州茅台酒股份有限公司\s*2024\s*年年度报告$/, // 运行页眉
  /^\d+\s*\/\s*143$/,                              // 页码“N / 143”
  /^-{0,2}\s*\d+\s*of\s*143\s*-{0,2}$/,            // 分页符“-- N of 143 --”
];

const lines = fs.readFileSync(SRC, 'utf-8').split('\n');
const kept = lines.filter((l) => !DROP.some((re) => re.test(l.trim())));
fs.writeFileSync(OUT, kept.join('\n'));

const dropped = lines.length - kept.length;
const residue = kept.filter((l) => DROP.some((re) => re.test(l.trim()))).length;
console.log(`源 ${lines.length} 行 → 清洗后 ${kept.length} 行（删除 ${dropped} 行，残留 ${residue} 行）`);
console.log(`已写出 ${path.basename(OUT)}`);
if (residue > 0) { console.error('仍有残留，检查正则'); process.exit(1); }

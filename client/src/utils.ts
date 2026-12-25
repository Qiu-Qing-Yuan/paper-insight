export const SUBCATEGORY_EN: Record<string, string> = {
  'LLM评测与基准': 'LLM Evaluation & Benchmarking',
  '推理与思维链': 'Reasoning & Chain-of-Thought',
  '代码生成与理解': 'Code Generation & Understanding',
  '提示与上下文学习': 'Prompting & In-Context Learning',
  '指令微调与对齐': 'Instruction Tuning & Alignment',
  '智能体与工具': 'Agents & Tool Use',
  '知识编辑与更新': 'Knowledge Editing & Updating',
  '高效推理与压缩': 'Efficient Inference & Compression',
  '幻觉与检测': 'Hallucination & Detection',
  '数据合成与增强': 'Data Synthesis & Augmentation',
  '长文本处理': 'Long Context Processing',
  '模型融合与路由': 'Model Merging & Routing',
  '安全与可控生成': 'Safety & Controllable Generation',
  'LLM研究': 'LLM Research',
  '同声传译': 'Simultaneous Translation',
  '翻译质量评估': 'Translation Quality Estimation',
  '机器翻译': 'Machine Translation',
  '语音合成与转换': 'Speech Synthesis & Conversion',
  '语音识别与理解': 'Speech Recognition & Understanding',
  '视觉语言模型': 'Vision-Language Models',
  '视频理解': 'Video Understanding',
  '多模态融合': 'Multimodal Fusion',
  '文本转语音': 'Text-to-Audio',
  '对话系统': 'Dialogue Systems',
  '阅读理解': 'Reading Comprehension',
  '问答系统': 'Question Answering',
  '作文评分': 'Essay Scoring',
  '检索增强生成': 'Retrieval-Augmented Generation',
  '信息检索': 'Information Retrieval',
  '知识检索': 'Knowledge Retrieval',
  '命名实体识别': 'Named Entity Recognition',
  '关系抽取': 'Relation Extraction',
  '事件抽取': 'Event Extraction',
  '知识图谱': 'Knowledge Graphs',
  '信息抽取': 'Information Extraction',
  '立场检测': 'Stance Detection',
  '观点挖掘': 'Opinion Mining',
  '情感分析': 'Sentiment Analysis',
  '偏见与公平': 'Bias & Fairness',
  '对抗攻击': 'Adversarial Attacks',
  '隐私保护': 'Privacy Protection',
  '水印与检测': 'Watermarking & Detection',
  '安全与对齐': 'Safety & Alignment',
  '语义解析': 'Semantic Parsing',
  '自然语言推理': 'Natural Language Inference',
  '文本分类': 'Text Classification',
  '语义相似度': 'Semantic Similarity',
  '语法纠错': 'Grammatical Error Correction',
  '关键词抽取': 'Keyphrase Extraction',
  'NLP研究': 'NLP Research',
  '文本摘要': 'Text Summarization',
  '文本生成': 'Text Generation',
  '临床NLP': 'Clinical NLP',
  '生物医学NLP': 'Biomedical NLP',
  '教育应用': 'Educational Applications',
  '评估方法': 'Evaluation Methods',
  '跨语言迁移': 'Cross-lingual Transfer',
  '低资源语言': 'Low-resource Languages',
  '其他': 'Other'
}

export function scholarUrl(title: string): string {
  return 'https://scholar.google.com/scholar?q=' + encodeURIComponent(title || '')
}

import type { Paper } from './types'
import type { WordRows } from './api'
import { toEnglish, wordStart } from './terms'

/** 各术语出现在多少篇论文里，从多到少 */
export function countWords(papers: Paper[], words: WordRows | undefined, topN = 150): [string, number][] {
  if (!words) return []
  const n = new Map<number, number>()
  for (const p of papers) for (const w of words.rows[p.row!] || []) n.set(w, (n.get(w) || 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, topN).map(([w, k]) => [words.of[w], k])
}

// Get the appropriate paper link URL
export function paperLinkUrl(paper: Paper): string {
  if (paper.pdf_url) return paper.pdf_url
  if (paper.source && paper.source !== 'ACL') return ''
  return `https://aclanthology.org/${paper.id}.pdf`
}

// 论文在官方论文库中的页面：ACL / EMNLP 在 ACL Anthology，其余在 OpenReview
export function sourcePage(paper: Paper): { label: string; url: string } {
  if (paper.page_url) {
    const host = new URL(paper.page_url).hostname
    return { label: { 'proceedings.mlr.press': 'PMLR', 'aclanthology.org': 'ACL Anthology', 'openreview.net': 'OpenReview' }[host] || '官方会议录', url: paper.page_url }
  }
  if (/^\d{4}\.[\w-]+\.\d+$/.test(paper.id)) {
    return { label: 'ACL Anthology', url: `https://aclanthology.org/${paper.id}/` }
  }
  return { label: 'OpenReview', url: `https://openreview.net/forum?id=${encodeURIComponent(paper.id)}` }
}

// 站内详情页地址，携带所在卷，跨会议打开时无需逐卷查找
export function paperTo(paper: Paper) {
  const query: Record<string, string> = paper.source && paper.year ? { v: `${paper.source}-${paper.year}` } : {}
  return { path: `/paper/${encodeURIComponent(paper.id)}`, query }
}

// 把文本按搜索词切段，供高亮显示
export function splitHits(text: string, q: string): { text: string; hit: boolean }[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return [{ text, hit: false }]
  // 用中文搜到的英文题目，标出对应的英文词
  const en = toEnglish(needle)
  if (en && !text.toLowerCase().includes(needle)) {
    return text.split(new RegExp(`(${wordStart(en.flat()).source}[a-z]*)`, 'i')).map((t, i) => ({ text: t, hit: i % 2 === 1 })).filter(t => t.text)
  }
  const lower = text.toLowerCase()
  const parts: { text: string; hit: boolean }[] = []
  let from = 0
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), hit: false })
    parts.push({ text: text.slice(at, at + needle.length), hit: true })
    from = at + needle.length
  }
  if (from < text.length) parts.push({ text: text.slice(from), hit: false })
  return parts
}

const STOPWORDS = new Set('a an and are as at be by can do does for from how in into is it its of on or that the their to toward towards using via we what when where which with without'.split(' '))

function titleWords(title: string): Set<string> {
  return new Set((title.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).filter(w => !STOPWORDS.has(w)))
}

// 同一细分方向内，按标题用词的重合度（越罕见的词权重越高）推荐相关论文
export function relatedPapers(paper: Paper, papers: Paper[], limit = 6): Paper[] {
  const pool = papers.filter(p => p.subcategory === paper.subcategory && p.id !== paper.id)
  const bags = pool.map(p => titleWords(p.title))
  const df: Record<string, number> = {}
  for (const bag of bags) for (const w of bag) df[w] = (df[w] || 0) + 1
  const words = [...titleWords(paper.title)]
  return pool
    .map((p, i) => ({
      p,
      score: words.reduce((s, w) => (bags[i].has(w) ? s + Math.log(1 + pool.length / df[w]) : s), 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(x => x.p)
}

/** 1st、2nd、3rd、11th…… */
const nth = (n: number) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')

// Generate BibTeX for a paper
export function generateBibtex(paper: Paper): string {
  const authors = (paper.authors || []).join(' and ')
  const key = (paper.authors?.[0]?.split(' ').pop()?.toLowerCase() || 'unknown') + paper.id.replace(/[^a-z0-9]/gi, '')
  const source = paper.source || 'ACL'
  const year = paper.year || 2025

  const proceedingsMap: Record<string, string> = {
    'ACL': `Proceedings of the ${nth(year - 1962)} Annual Meeting of the Association for Computational Linguistics (ACL ${year})`,
    'EMNLP': `Proceedings of the ${year} Conference on Empirical Methods in Natural Language Processing (EMNLP ${year})`,
    'ICML': `Proceedings of the ${nth(year - 1983)} International Conference on Machine Learning (ICML ${year})`,
    'ICLR': `Proceedings of the ${nth(year - 2012)} International Conference on Learning Representations (ICLR ${year})`,
    'NeurIPS': `Proceedings of the ${nth(year - 1986)} Conference on Neural Information Processing Systems (NeurIPS ${year})`,
  }
  const booktitle = proceedingsMap[source] || `Proceedings of ${source} ${year}`

  const url = paper.pdf_url || (source === 'ACL' ? `https://aclanthology.org/${paper.id}/` : '')

  return `@inproceedings{${key},
  title     = {${paper.title}},
  author    = {${authors}},
  booktitle = {${booktitle}},
  year      = {${year}},
  url       = {${url}}
}`
}

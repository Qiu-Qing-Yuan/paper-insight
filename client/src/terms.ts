// 中文搜索词 → 英文论文里的写法。论文的题目和大多数摘要只有英文，用中文搜时靠它换成英文去找。
// 每行：中文说法（用 / 分隔）= 英文写法（用 / 分隔，从词首匹配）
const TABLE = `
大模型/大语言模型/大型语言模型=llm/large language model
语言模型=language model/llm
智能体/代理=agent
多智能体=multi-agent/multiagent
强化学习=reinforcement learning/rl
深度学习=deep learning
机器学习=machine learning
模仿学习=imitation learning
监督学习=supervised learning
自监督=self-supervised
半监督=semi-supervised
无监督=unsupervised
弱监督=weakly supervised/weakly-supervised
对比学习=contrastive
联邦学习=federated
迁移学习=transfer learning
元学习=meta-learning/meta learning
持续学习/终身学习/增量学习=continual learning/lifelong/incremental learning
主动学习=active learning
在线学习=online learning
课程学习=curriculum
表示学习/表征学习=representation learning
多任务=multi-task/multitask
上下文学习=in-context
上下文=context
长上下文/长文本=long-context/long context
推理=reasoning/inference
数学推理=math reasoning/mathematical reasoning/math
数学=math
思维链=chain-of-thought/chain of thought/cot
规划=planning
提示/提示词=prompt
提示注入=prompt injection
微调=fine-tun/finetun/lora
预训练=pre-train/pretrain
后训练=post-train
对齐=align
偏好优化/偏好学习=preference
奖励模型=reward model
奖励=reward
人类反馈=human feedback/rlhf
安全=safety/safe
越狱=jailbreak
红队=red teaming/red-teaming
后门=backdoor
水印=watermark
隐私=privacy/private
差分隐私=differential privacy/differentially private
机器遗忘/遗忘学习=unlearning
幻觉=hallucinat
偏见=bias
公平/公平性=fairness/fair
毒性=toxic
仇恨言论=hate speech
虚假信息/假新闻=misinformation/fake news
事实核查=fact-check/fact check/fact verification
可解释性/可解释=interpretab/explainab
机制可解释性=mechanistic
稀疏自编码器=sparse autoencoder
鲁棒性/鲁棒/稳健=robust
对抗=adversarial
对抗攻击=adversarial attack
泛化=generaliz
分布外=out-of-distribution/ood
不确定性=uncertainty
校准=calibrat
检索=retriev
检索增强/检索增强生成=retrieval-augmented/retrieval augmented/rag
知识图谱=knowledge graph
知识编辑/模型编辑=knowledge editing/model editing
知识蒸馏/蒸馏=distill
量化=quantiz
剪枝=pruning/prune
稀疏=sparse/sparsity
压缩=compress
加速=accelerat/speedup/faster
高效=efficient
混合专家/专家混合=mixture-of-experts/mixture of experts/moe
注意力/注意力机制=attention
状态空间模型=state space/mamba
词元/令牌=token
分词=tokeniz
嵌入=embedding
推测解码/投机解码=speculative
解码=decoding
扩散模型/扩散=diffusion
流匹配=flow matching
生成模型=generative model
图像生成/文生图=image generation/text-to-image
视频生成/文生视频=video generation/text-to-video
视频=video
图像=image
图像编辑=image editing
超分辨率=super-resolution
目标检测=object detection
分割=segmentation
三维/3d=3d
三维重建=3d reconstruction/reconstruction
高斯泼溅=gaussian splatting
点云=point cloud
多模态=multimodal/multi-modal/vision-language/mllm
视觉语言模型=vision-language/vlm
视觉=vision/visual
语音=speech
语音识别=speech recognition/asr
音频=audio
音乐=music
机器人=robot
具身/具身智能=embodied
自动驾驶=autonomous driving/driving
世界模型=world model
操控/操作=manipulation
图神经网络=graph neural network/gnn
图=graph
分子=molecul
蛋白质=protein
药物=drug
医疗/医学/临床=medical/clinical/health
生物=biolog/genom/protein
时间序列=time series/time-series
偏微分方程=pde/partial differential
科学=scientific/science
天气/气候=weather/climate
表格=tabular/table
推荐/推荐系统=recommend
因果/因果推断=causal
贝叶斯=bayesian
高斯过程=gaussian process
最优传输=optimal transport
优化=optimiz
优化器=optimizer
梯度=gradient
凸优化=convex
博弈/博弈论=game/nash
老虎机=bandit
马尔可夫=markov
理论=theor
收敛=convergence
缩放定律/规模定律=scaling law
机器翻译/翻译=translation
摘要=summariz
问答=question answering/qa
对话=dialog/conversation
信息抽取=information extraction/extraction
命名实体识别/实体识别=named entity/entity recognition
关系抽取=relation extraction
情感分析=sentiment
文本分类=text classification
文本生成=text generation
语义解析=semantic parsing
句法=syntax/syntactic/parsing
语料库=corpus/corpora
多语言=multilingual
跨语言=cross-lingual/crosslingual
低资源=low-resource
代码/代码生成=code
编程/程序=program/coding
工具调用/工具使用=tool
测试时/测试时训练=test-time
基准/评测基准=benchmark
评测/评估=evaluat
数据集=dataset
合成数据=synthetic data
数据选择=data selection
角色扮演=role-play/role play
心理=psycholog/mental
教育=education/student
法律=legal/law
金融=financ
社会模拟=social simulation/simulat
记忆=memory
零样本=zero-shot
少样本=few-shot
神经网络=neural network
脉冲神经网络=spiking
脑/大脑=brain/neuro
`
const DICT = new Map<string, string[]>()
for (const line of TABLE.trim().split('\n')) {
  const [zh, en] = line.split('=')
  for (const z of zh.split('/')) DICT.set(z, en.split('/'))
}
const LONGEST = Math.max(...[...DICT.keys()].map(k => k.length))
const HAN = /[\u4e00-\u9fff]/

/**
 * 把中文搜索词换成英文条件：外层各组都要满足，组内满足一个就行。
 * 「多模态 推理」→ [[multimodal, …], [reasoning, …]]。没有中文，或有认不出的词时返回 null
 */
export function toEnglish(query: string): string[][] | null {
  const q = query.trim().toLowerCase()
  if (!HAN.test(q)) return null
  const out: string[][] = []
  for (const word of q.split(/[\s,，、+的]+/).filter(Boolean)) {
    if (!HAN.test(word)) { out.push([word]); continue }
    for (let i = 0; i < word.length;) {
      let n = Math.min(LONGEST, word.length - i)
      while (n && !DICT.has(word.slice(i, i + n))) n--
      if (!n) return null
      out.push(DICT.get(word.slice(i, i + n))!)
      i += n
    }
  }
  return out.length ? out : null
}

/** 从词首匹配；三个字母以内多半是缩写，要求整词 */
export function wordStart(terms: string[], flags = 'i'): RegExp {
  const one = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]/g, '[ -]?') + (t.length <= 3 ? '(?![a-z0-9])' : '')
  return new RegExp(`(?<![a-z0-9])(?:${terms.map(one).join('|')})`, flags)
}

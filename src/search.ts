import type { Data, Post } from './model';

const words = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const stop = new Set(['a','an','the','is','it','for','of','to','in','and','or','i','me','my','do','does','how','what','why','are','was','you','your','with','can','about']);
const terms = (text: string) => words(text).filter(word => !stop.has(word));

export function buildSearchIndex(posts: Post[]) {
  const documents = new Map<string, { post: Post; length: number; phrase: string }>();
  const postings = new Map<string, Map<string, number>>();
  let totalLength = 0;
  for (const post of posts) {
    const tokens = terms(post.text);
    documents.set(post.id, { post, length: tokens.length, phrase: ` ${words(post.text).join(' ')} ` });
    totalLength += tokens.length;
    for (const token of tokens) {
      const matches = postings.get(token) || new Map<string, number>();
      matches.set(post.id, (matches.get(post.id) || 0) + 1);
      postings.set(token, matches);
    }
  }
  return { documents, postings, averageLength: totalLength / Math.max(1, posts.length) || 1 };
}

// BM25 rewards distinctive words and saturates repeated terms. Coverage and
// phrase matching help natural queries; recency breaks ties without popularity.
export function searchPosts(data: Data, query: string, index = buildSearchIndex(data.posts)) {
  const tokens = [...new Set(terms(query))];
  if (!tokens.length) return [];
  const blocked = new Set(data.current ? data.blocks[data.current] || [] : []);
  const scores = new Map<string, { score: number; matched: number }>();
  for (const token of tokens) {
    const matches = index.postings.get(token);
    if (!matches) continue;
    const rarity = Math.log(1 + (index.documents.size - matches.size + 0.5) / (matches.size + 0.5));
    for (const [id, frequency] of matches) {
      const doc = index.documents.get(id)!;
      if (blocked.has(doc.post.author)) continue;
      const rank = scores.get(id) || { score: 0, matched: 0 };
      rank.score += rarity * frequency * 2.2 / (frequency + 1.2 * (0.25 + 0.75 * doc.length / index.averageLength));
      rank.matched++;
      scores.set(id, rank);
    }
  }
  const phrase = ` ${words(query).join(' ')} `;
  return [...scores].map(([id, rank]) => {
    const doc = index.documents.get(id)!;
    const exactPhrase = tokens.length > 1 && doc.phrase.includes(phrase);
    return { post: doc.post, coverage: rank.matched, score: rank.score * (exactPhrase ? 1.3 : 1) };
  }).sort((a, b) => b.coverage - a.coverage || b.score - a.score || b.post.created - a.post.created || a.post.id.localeCompare(b.post.id)).map(result => result.post);
}

const discoveryStop = new Set(['that','this','these','those','they','them','their','there','here','have','has','had','been','being','were','will','would','could','should','when','where','which','who','what','some','any','every','other','another','else','just','really','quite','still','more','most','less','much','many','very','also','only','than','then','from','into','over','under','through','while','after','before','because','without','with','about','even','ever','never','always','almost','already','finally','actually','genuinely','something','anything','everything','nothing','someone','anyone','everyone','people','things','thing','think','thought','know','want','wanted','wish','like','good','better','best','made','make','making','take','taking','took','getting','started','starting','going','went','come','comes','sounds','feel','felt','look','looked','tell','told','asked','trying','tried','help','helps','helped','part','kind','last','first','years','year','days','day','time','back']);

export function surpriseCandidates(data: Data, currentQuery = '') {
  const blocked = data.current ? data.blocks[data.current] || [] : [];
  const visible = data.posts.filter(post => !blocked.includes(post.author));
  const candidates = [...new Set(visible.flatMap(post => terms(post.text)))];
  const descriptive = candidates.filter(term => term.length >= 4 && !discoveryStop.has(term) && /\p{L}/u.test(term));
  const choices = descriptive.length ? descriptive : candidates;
  const current = words(currentQuery).join(' ');
  const alternatives = choices.filter(term => term !== current);
  return alternatives.length ? alternatives : choices;
}

export type RadarNews = {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
};

export const chinaScoreRules = {
  threshold: 68,
  maxAgeHours: 72,
  maxImpact: 50,
  maxRecency: 30,
  maxDetail: 20,
} as const;

export type ChinaNewsReport = {
  sourceId: string;
  source: string;
  url: string;
};

export type ChinaStory = RadarNews & {
  sourceId: string;
  dayOnly?: boolean;
  summary: string;
  category: string;
  reason: string;
  score: number;
  rank: number;
  reports: ChinaNewsReport[];
};

export type ChinaNewsSource = {
  id: string;
  name: string;
  checkedAt: string | null;
  stale: boolean;
};

export type ChinaNews = {
  sources: ChinaNewsSource[];
  items: ChinaStory[];
};

export type AiPick = RadarNews & {
  id: string;
  aihotUrl: string;
  date: string;
  publishedAt: string;
  category: string;
  summary: string;
  reason: string;
  score: number | null;
};

export type AiHotTopic = {
  id: string;
  rank: number;
  title: string;
  url: string;
  signalCount: number | null;
};

export type AiRadar = {
  items?: AiPick[];
  hot?: AiHotTopic[];
  updatedAt: string | null;
  stale: boolean;
  officialAvailable: boolean;
};

export const trendingPeriods = ["daily", "weekly", "monthly"] as const;
export type TrendingPeriod = (typeof trendingPeriods)[number];

export type TrendingRepo = {
  name: string;
  url: string;
  description: string;
  language: string;
  stars: string;
  forks: string;
  periodStars: string;
};

export type TrendingRadar = {
  items: TrendingRepo[];
  updatedAt: string | null;
  stale: boolean;
};


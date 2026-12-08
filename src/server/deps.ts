type ZMember = { member: string; score: number };

/** Writes that can be queued inside a WATCH/MULTI/EXEC transaction. */
export type TxWrites = {
  set(key: string, value: string): Promise<void>;
  del(...keys: string[]): Promise<void>;
  expire(key: string, seconds: number): Promise<void>;
  incrBy(key: string, value: number): Promise<void>;
  hSet(key: string, values: Record<string, string>): Promise<void>;
  hDel(key: string, fields: string[]): Promise<void>;
  hIncrBy(key: string, field: string, value: number): Promise<void>;
  zAdd(key: string, ...members: ZMember[]): Promise<void>;
  zRem(key: string, members: string[]): Promise<void>;
};

export type Tx = TxWrites & {
  multi(): Promise<void>;
  /** True when the queued writes committed; false when a watched key moved. */
  exec(): Promise<boolean>;
  discard(): Promise<void>;
};

/** The part of Devvit's Redis client the game uses. */
export type RedisLike = {
  get(key: string): Promise<string | undefined>;
  mGet(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string): Promise<void>;
  del(...keys: string[]): Promise<void>;
  incrBy(key: string, value: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, values: Record<string, string>): Promise<void>;
  hDel(key: string, fields: string[]): Promise<void>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(key: string, ...members: ZMember[]): Promise<void>;
  zRange(
    key: string,
    start: number,
    stop: number,
    options?: { reverse?: boolean }
  ): Promise<ZMember[]>;
  zRangeByScore(
    key: string,
    min: number,
    max: number,
    limit: number
  ): Promise<ZMember[]>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRem(key: string, members: string[]): Promise<void>;
  zRemRangeByRank(key: string, start: number, stop: number): Promise<void>;
  watch(...keys: string[]): Promise<Tx>;
};

export type NewPost = {
  title: string;
  postData: Record<string, string | number>;
  textFallback: { text: string };
};

export type SeenPost = { id: string; title: string; createdAt: number };

export type RedditLike = {
  submitPost(post: NewPost): Promise<{ id: string }>;
  /** Recent posts by this app, newest first, for reconciliation. */
  recentAppPosts(limit: number): Promise<SeenPost[]>;
  isModerator(username: string): Promise<boolean>;
  submitComment(postId: string, text: string): Promise<void>;
};

/** Who is asking, and from which post. Never from the request body. */
export type RequestContext = {
  userId: string | undefined;
  username: string | undefined;
  postId: string | undefined;
  subredditName: string | undefined;
};

export type Deps = {
  redis: RedisLike;
  reddit: RedditLike;
  context: () => RequestContext;
  now: () => number;
  /** Random ids and nonces; injectable so tests are repeatable. */
  randomId: () => string;
};

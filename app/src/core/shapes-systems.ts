// The drawn shapes of a system: clients, compute, network, storage, messaging. The rest: shapes-general.ts.

import { marked, picture, type Shape } from './shape-kinds.js'
import { arc, between, box, cloudAt, curve, cylinder, dot, globe, line, MARKS, oval, type Pt, person, pointer, titleBar } from './shape-pieces.js'

export const SYSTEMS = {
  // ---- Clients
  user: picture('Clients', 'User', 'a person', [76, 86], (w, h) => person(0, 0, w, h), 'person client customer actor'),
  users: picture(
    'Clients',
    'Users',
    'a team or many people',
    [128, 86],
    (w, h) => {
      const r = h * 0.15
      return [
        ...person(w * 0.25, h * 0.1, w * 0.5, h * 0.9),
        dot(w * 0.17, h * 0.28, r),
        curve([
          [w * 0.27, h * 0.6],
          [w * 0.17, h * 0.53],
          [w * 0.06, h * 0.6],
          [w * 0.01, h * 0.76],
          [0, h * 0.9],
        ]),
        line([0, h * 0.9], [w * 0.2, h * 0.9]),
        dot(w * 0.83, h * 0.28, r),
        curve([
          [w * 0.73, h * 0.6],
          [w * 0.83, h * 0.53],
          [w * 0.94, h * 0.6],
          [w * 0.99, h * 0.76],
          [w, h * 0.9],
        ]),
        line([w, h * 0.9], [w * 0.8, h * 0.9]),
      ]
    },
    'people group audience',
  ),
  agent: picture(
    'Clients',
    'AI agent',
    'an AI agent or bot',
    [92, 88],
    (w, h) => [
      box(0, h * 0.24, w, h * 0.76, 16),
      line([w / 2, h * 0.24], [w / 2, h * 0.1]),
      dot(w / 2, h * 0.05, h * 0.05),
      dot(w * 0.3, h * 0.54, 5),
      dot(w * 0.7, h * 0.54, 5),
      curve(arc(w / 2, h * 0.7, w * 0.16, h * 0.1, 160, 20, 4)),
    ],
    'robot bot claude llm assistant',
  ),
  phone: picture('Clients', 'Phone', 'a phone client', [68, 124], (w, h) => [box(0, 0, w, h, 12), line([w * 0.34, h - 10], [w * 0.66, h - 10])], 'mobile iphone app'),
  tablet: {
    group: 'Clients',
    is: 'an iPad or tablet client',
    also: 'ipad',
    w: 200,
    h: 140,
    room: [50, 60],
    text: 'middle',
    drawn: 'solid',
    radius: 18,
    parts: (w, h) => [box(10, 10, w - 20, h - 20, 8)],
  },
  laptop: {
    group: 'Clients',
    is: 'a computer: a Mac, a desktop client',
    also: 'mac macbook computer',
    w: 240,
    h: 150,
    room: [80, 70],
    text: 'middle',
    parts: (w, h) => [
      box(w * 0.08, 0, w * 0.84, h - 14, 12),
      line([w * 0.055, h - 13], [w * 0.945, h - 13], [w, h], [0, h], [w * 0.055, h - 13]),
      line([w * 0.43, h - 13], [w * 0.445, h - 8], [w * 0.555, h - 8], [w * 0.57, h - 13]),
    ],
  },
  desktop: {
    group: 'Clients',
    is: 'a desktop computer or a monitor',
    also: 'imac screen display pc',
    w: 220,
    h: 136,
    room: [40, 60],
    text: 'middle',
    // the screen is the body; the stand hangs below it
    drawn: 'solid',
    radius: 10,
    parts: (w, h) => [line([0, h - 20], [w, h - 20]), line([w * 0.43, h], [w * 0.4, h + 32]), line([w * 0.57, h], [w * 0.6, h + 32]), line([w * 0.32, h + 32], [w * 0.68, h + 32])],
  },
  window: {
    group: 'Clients',
    title: 'Mac window',
    is: 'an app window',
    also: 'app mac desktop',
    w: 220,
    h: 140,
    room: [40, 80],
    text: 'middle',
    drawn: 'solid',
    radius: 14,
    parts: w => titleBar(w),
  },
  browser: {
    group: 'Clients',
    is: 'a web page or web client',
    also: 'website web app safari chrome url',
    w: 220,
    h: 140,
    room: [40, 80],
    text: 'middle',
    drawn: 'solid',
    radius: 14,
    parts: w => [...titleBar(w), box(64, 7, w - 78, 14, 7)],
  },
  tabs: {
    group: 'Clients',
    title: 'Browser tabs',
    is: 'a browser with several tabs or pages',
    also: 'chrome pages',
    w: 240,
    h: 150,
    room: [40, 90],
    text: 'middle',
    drawn: 'solid',
    radius: 14,
    parts: w => {
      const t = (w - 74) / 2.3
      return [
        ...[14, 28, 42].map(x => oval(x, 12, 7, 7)),
        line([0, 30], [60, 30], [66, 9], [60 + t, 9], [66 + t, 30], [w, 30]),
        line([66 + t, 9], [60 + t * 2, 9], [66 + t * 2, 30]),
        line([0, 52], [w, 52]),
        box(16, 35, w - 32, 12, 6),
      ]
    },
  },
  terminal: {
    group: 'Clients',
    is: 'a terminal, a command line, a script',
    also: 'cli shell console tab',
    w: 220,
    h: 140,
    room: [70, 80],
    text: 'middle',
    drawn: 'solid',
    radius: 14,
    parts: w => [...titleBar(w), line([16, 42], [25, 49], [16, 56]), line([30, 57], [43, 57])],
  },
  tv: picture(
    'Clients',
    'TV',
    'a TV or a streaming client',
    [120, 88],
    (w, h) => [box(0, 0, w, h * 0.82, 10), line([w * 0.3, h], [w * 0.38, h * 0.82]), line([w * 0.7, h], [w * 0.62, h * 0.82])],
    'television screen streaming',
  ),
  sensor: picture(
    'Clients',
    'Sensor',
    'an IoT device or sensor',
    [92, 88],
    (w, h) => [
      box(w * 0.22, h * 0.42, w * 0.56, h * 0.58, 8),
      dot(w / 2, h * 0.71, h * 0.1),
      curve(arc(w / 2, h * 0.4, w * 0.2, h * 0.18, 215, 325, 4)),
      curve(arc(w / 2, h * 0.4, w * 0.42, h * 0.38, 215, 325, 4)),
    ],
    'iot device embedded hardware',
  ),
  camera: picture(
    'Clients',
    'Camera',
    'a camera or video source',
    [104, 76],
    (w, h) => [box(0, h * 0.18, w, h * 0.82, 10), line([w * 0.32, h * 0.18], [w * 0.38, 0], [w * 0.62, 0], [w * 0.68, h * 0.18]), dot(w / 2, h * 0.59, h * 0.25)],
    'photo capture',
  ),

  // ---- Compute
  service: {
    group: 'Compute',
    is: 'one service, function or process',
    also: 'box server app microservice backend',
    w: 180,
    h: 90,
    room: [40, 40],
    text: 'middle',
    drawn: 'solid',
  },
  servers: {
    group: 'Compute',
    title: 'Service, many copies',
    words: 'Service',
    is: 'many copies of one service',
    also: 'fleet replicas horizontal scale stateless',
    w: 190,
    h: 100,
    room: [60, 50],
    text: 'middle',
    parts: (w, h) => [box(0, 14, w - 14, h - 14, 14), line([14, 14], [14, 7], [w - 7, 7], [w - 7, h - 10], [w - 14, h - 10]), line([22, 7], [22, 0], [w, 0], [w, h - 18], [w - 7, h - 18])],
  },
  api: marked('braces', 'Compute', 'API', 'an API or an endpoint', 'rest graphql grpc endpoint http'),
  function: marked('lambda', 'Compute', 'Function', 'a serverless function', 'lambda serverless worker edge'),
  worker: marked('gear', 'Compute', 'Worker', 'a background worker', 'consumer processor job engine'),
  job: marked('clock', 'Compute', 'Scheduled job', 'a job that runs on a schedule', 'cron timer batch launchd'),
  model: marked('spark', 'Compute', 'AI model', 'a model or an AI service', 'llm ml inference claude gpt'),
  server: {
    group: 'Compute',
    title: 'Server rack',
    is: 'a physical server or a rack',
    also: 'machine host bare metal vm',
    w: 170,
    h: 150,
    room: [40, 130],
    text: 'below',
    picture: [120, 108],
    parts: (w, h) =>
      [0, 1, 2].flatMap(i => {
        const [y, u] = [(h * i) / 3 + 2, h / 3 - 6]
        return [box(0, y, w, u, 6), dot(w - 14, y + u / 2, 4), line([12, y + u / 2], [w * 0.5, y + u / 2])]
      }),
  },
  container: {
    group: 'Compute',
    is: 'a container or a package',
    also: 'docker pod kubernetes cube module',
    w: 180,
    h: 130,
    room: [70, 70],
    text: 'middle',
    parts: (w, h) => {
      const d = Math.min(26, w * 0.15)
      return [box(0, d, w - d, h - d, 2), line([0, d], [d, 0], [w, 0], [w, h - d], [w - d, h]), line([w - d, d], [w, 0])]
    },
  },
  cluster: {
    group: 'Compute',
    is: 'a cluster of nodes',
    also: 'kubernetes nodes hexagon ring',
    w: 180,
    h: 150,
    room: [80, 60],
    text: 'middle',
    parts: (w, h) => {
      const p: Pt[] = [
        [w * 0.27, 10],
        [w * 0.73, 10],
        [w - 10, h / 2],
        [w * 0.73, h - 10],
        [w * 0.27, h - 10],
        [10, h / 2],
      ]
      return p.flatMap((a, i) => [dot(a[0], a[1], 9), between(a, 9, p[(i + 1) % 6] as Pt, 9)])
    },
  },
  chip: picture(
    'Compute',
    'Chip',
    'a CPU, a GPU or a microcontroller',
    [96, 96],
    (w, h) => [
      box(w * 0.16, h * 0.16, w * 0.68, h * 0.68, 8),
      box(w * 0.34, h * 0.34, w * 0.32, h * 0.32, 4),
      ...[0.32, 0.5, 0.68].flatMap(f => [line([w * f, 0], [w * f, h * 0.16]), line([w * f, h * 0.84], [w * f, h]), line([0, h * f], [w * 0.16, h * f]), line([w * 0.84, h * f], [w, h * f])]),
    ],
    'cpu gpu processor hardware esp32',
  ),

  // ---- Network
  gateway: {
    group: 'Network',
    title: 'API gateway',
    words: 'API gateway',
    is: 'an API gateway or load balancer, drawn tall so many clients reach it',
    also: 'proxy ingress nginx reverse proxy',
    w: 180,
    h: 240,
    room: [40, 40],
    text: 'middle',
    drawn: 'solid',
    mark: 'gate',
    parts: w => MARKS.gate(w - 38, 12, 26),
  },
  balancer: picture(
    'Network',
    'Load balancer',
    'a load balancer: one way in, many out',
    [100, 100],
    (w, h) => [
      oval(0, 0, w, h),
      line([w * 0.16, h / 2], [w * 0.42, h / 2]),
      ...pointer(w * 0.42, h * 0.5, w * 0.74, h * 0.25),
      ...pointer(w * 0.42, h * 0.5, w * 0.84, h * 0.5),
      ...pointer(w * 0.42, h * 0.5, w * 0.74, h * 0.75),
    ],
    'lb nginx haproxy split',
  ),
  cloud: {
    group: 'Network',
    is: 'the internet, a CDN or an outside service',
    also: 'aws saas third party external',
    w: 210,
    h: 130,
    room: [80, 70],
    text: 'middle',
    parts: cloudAt,
  },
  internet: picture('Network', 'Internet', 'the public web, a domain or DNS', [90, 90], globe, 'globe world web dns domain www'),
  cdn: picture(
    'Network',
    'CDN',
    'a CDN: copies close to the user',
    [124, 96],
    (w, h) => {
      const [cx, cy, r] = [w / 2, h / 2, h * 0.25]
      const spots: Pt[] = [
        [10, 12],
        [w - 10, 12],
        [10, h - 12],
        [w - 10, h - 12],
      ]
      return [
        dot(cx, cy, r),
        oval(cx - r * 0.44, cy - r, r * 0.88, r * 2),
        line([cx - r, cy], [cx + r, cy]),
        ...spots.flatMap(([x, y]) => {
          const [dx, dy] = [cx - x, cy - y]
          const n = Math.hypot(dx, dy)
          return [dot(x, y, 9), line([x + (dx / n) * 9, y + (dy / n) * 9], [cx - (dx / n) * r, cy - (dy / n) * r])]
        }),
      ]
    },
    'edge cloudflare cloudfront pop',
  ),
  router: picture(
    'Network',
    'Router',
    'a router or a switch',
    [116, 76],
    (w, h) => {
      const lid = h * 0.26
      return [...cylinder(0, 0, w, h, lid), ...pointer(w * 0.58, lid * 0.7, w * 0.84, lid * 0.7), ...pointer(w * 0.42, lid * 1.3, w * 0.16, lid * 1.3)]
    },
    'switch network packet',
  ),
  firewall: picture(
    'Network',
    'Firewall',
    'a firewall or a network boundary',
    [104, 84],
    (w, h) => [
      box(0, 0, w, h, 2),
      ...[1, 2, 3].map(i => line([0, (h * i) / 4], [w, (h * i) / 4])),
      ...[0, 1, 2, 3].flatMap(r => (r % 2 ? [1 / 3, 2 / 3] : [1 / 6, 1 / 2, 5 / 6]).map(f => line([w * f, (h * r) / 4], [w * f, (h * (r + 1)) / 4]))),
    ],
    'waf brick wall security group',
  ),
  antenna: picture(
    'Network',
    'Wireless',
    'a radio link: wifi, cellular, Bluetooth',
    [96, 90],
    (w, h) => [
      line([w * 0.3, h], [w / 2, h * 0.3], [w * 0.7, h]),
      line([w * 0.385, h * 0.7], [w * 0.615, h * 0.7]),
      dot(w / 2, h * 0.24, 5),
      ...[0.2, 0.36].flatMap(r => [curve(arc(w / 2, h * 0.24, w * r, h * r * 0.9, -42, 42, 4)), curve(arc(w / 2, h * 0.24, w * r, h * r * 0.9, 138, 222, 4))]),
    ],
    'wifi radio tower cellular bluetooth 5g',
  ),

  limiter: marked('gauge', 'Network', 'Rate limiter', 'a limit on how often a caller may act', 'throttle quota token bucket gauge'),
  webhook: marked('plug', 'Network', 'Integration', 'a plug into an outside service: a webhook, a connector', 'webhook plugin connector adapter'),
  socket: marked('twoWay', 'Network', 'Live connection', 'a server that holds open connections', 'websocket sse realtime long poll push'),
  // ---- Storage
  database: {
    group: 'Storage',
    is: 'a database',
    also: 'db sql postgres mysql dynamodb cylinder',
    w: 170,
    h: 130,
    room: [40, 80],
    text: 'middle',
    parts: (w, h) => cylinder(0, 0, w, h, Math.min(18, h * 0.12)),
  },
  replicas: {
    group: 'Storage',
    title: 'Database, with replicas',
    words: 'Database',
    is: 'a database and its read replicas',
    also: 'read replica standby primary db',
    w: 200,
    h: 150,
    room: [70, 100],
    text: 'middle',
    parts: (w, h) => {
      const lid = Math.min(16, h * 0.11)
      const [fw, fh] = [w - 20, h - 18]
      return [
        ...cylinder(0, 18, fw, fh, lid),
        ...[1, 2].flatMap(i => {
          const [x, y] = [10 * i, 18 - 9 * i]
          return [
            curve(arc(x + fw / 2, y + lid, fw / 2, lid, 188, 360, 8)),
            curve([
              [x + fw, y + lid],
              [x + fw, y + (fh * 2) / 3],
              [x + fw, y + fh - lid],
              [x + fw - 4, y + fh - lid + 5],
              [x + fw - 10, y + fh - lid + 8],
            ]),
          ]
        }),
      ]
    },
  },
  shards: picture(
    'Storage',
    'Sharded database',
    'a database split into shards',
    [180, 78],
    (w, h) => [0, 1, 2].flatMap(i => cylinder(i * (w * 0.355), 0, w * 0.29, h, h * 0.12)),
    'partition shard db horizontal',
  ),
  cache: marked('bolt', 'Storage', 'Cache', 'a cache or in-memory store', 'redis memcached memory fast'),

  search: marked('lens', 'Storage', 'Search index', 'a search index', 'elasticsearch opensearch find'),
  vectors: marked('nodes', 'Storage', 'Vector store', 'a vector store for embeddings', 'embedding pgvector pinecone rag'),
  bucket: {
    group: 'Storage',
    is: 'object storage (S3, R2, B2)',
    also: 's3 r2 b2 gcs blob object storage pail',
    w: 180,
    h: 170,
    room: [80, 110],
    text: 'middle',
    parts: (w, h) => {
      const rim = Math.min(15, h * 0.09)
      const top = Math.min(36, h * 0.22) // the handle
      const foot = rim * 0.8
      const slant = w * 0.12
      return [
        curve(arc(w / 2, top + rim, w / 2 - 3, top + rim, 180, 360, 8)),
        oval(0, top, w, rim * 2),
        line([0, top + rim], [slant, h - foot]),
        curve(arc(w / 2, h - foot, w / 2 - slant, foot, 180, 0)),
        line([w - slant, h - foot], [w, top + rim]),
      ]
    },
  },
  archive: {
    group: 'Storage',
    title: 'Archive box',
    is: 'cold storage or an archive (S3 Glacier, Deep Archive)',
    also: 'glacier cold backup box',
    w: 200,
    h: 150,
    room: [70, 110],
    text: 'middle',
    parts: (w, h) => [box(0, 0, w, 30, 6), line([8, 30], [8, h], [w - 8, h], [w - 8, 30]), box(w / 2 - 22, 38, 44, 11, 5)],
  },
  disk: picture(
    'Storage',
    'Disk',
    'a disk or a volume',
    [92, 100],
    (w, h) => [box(0, 0, w, h, 8), dot(w / 2, h * 0.4, w * 0.36), dot(w / 2, h * 0.4, w * 0.09), line([w * 0.82, h * 0.86], [w * 0.58, h * 0.48]), dot(w * 0.84, h * 0.88, 4)],
    'ssd hdd ebs volume drive',
  ),
  warehouse: {
    group: 'Storage',
    title: 'Data warehouse',
    is: 'a data warehouse',
    also: 'snowflake bigquery redshift analytics lake',
    w: 200,
    h: 150,
    room: [50, 90],
    text: 'middle',
    parts: (w, h) => [
      line([0, h], [0, h * 0.28], [w / 2, 0], [w, h * 0.28], [w, h], [0, h]),
      line([0, h * 0.28], [w, h * 0.28]),
      line([w * 0.34, h], [w * 0.34, h * 0.74], [w * 0.66, h * 0.74], [w * 0.66, h]),
      ...[0.83, 0.915].map(f => line([w * 0.34, h * f], [w * 0.66, h * f])),
    ],
  },
  notebook: {
    group: 'Storage',
    title: 'Record book',
    words: 'Record',
    is: 'a record, a log or a repo',
    also: 'log ledger git repo journal wal audit',
    w: 200,
    h: 130,
    room: [90, 60],
    text: 'middle',
    parts: (w, h) => [box(8, 0, w - 8, h, 12), line([32, 0], [32, h]), ...[0.18, 0.39, 0.61, 0.82].map(f => line([0, h * f], [18, h * f]))],
  },
  table: picture(
    'Storage',
    'Table',
    'rows and columns',
    [130, 90],
    (w, h) => [box(0, 0, w, h, 6), ...[1, 2, 3].map(i => line([0, (h * i) / 4], [w, (h * i) / 4])), line([w * 0.34, 0], [w * 0.34, h]), line([w * 0.67, 0], [w * 0.67, h])],
    'rows columns spreadsheet grid',
  ),
  entity: {
    group: 'Storage',
    title: 'Table with fields',
    is: 'a data model: its name on line one, then one field per line',
    also: 'entity schema erd model class columns',
    w: 200,
    h: 120,
    room: [30, 14],
    text: 'corner',
    words: 'users\nid\nemail\ncreated_at',
    parts: (w, h) => [box(-8, -8, w + 16, h + 16, 10), line([-8, 29], [w + 8, 29])],
  },

  // ---- Messaging
  queue: picture('Messaging', 'Queue', 'a queue', [200, 50], (w, h) => [box(0, 0, w, h, 10), ...[0.2, 0.4, 0.6, 0.8].map(f => line([w * f, 0], [w * f, h]))], 'sqs rabbitmq kafka jobs buffer'),
  stream: picture(
    'Messaging',
    'Stream',
    'a stream or topic with partitions, such as Kafka',
    [200, 96],
    (w, h) =>
      [0, 1, 2].flatMap(i => {
        const [y, u, n] = [(h * i) / 3 + 1, h / 3 - 8, [0.9, 0.72, 0.82][i] as number]
        return [
          box(0, y, w * n, u, 4),
          ...[0.18, 0.36, 0.54].map(f => line([w * f, y], [w * f, y + u])),
          line([w * n + 5, y + u / 2], [w * n + 17, y + u / 2]),
          line([w * n + 12, y + u / 2 - 4], [w * n + 17, y + u / 2], [w * n + 12, y + u / 2 + 4]),
        ]
      }),
    'kafka topic partition log kinesis',
  ),
  topic: picture(
    'Messaging',
    'Publish and subscribe',
    'one message to many readers',
    [120, 90],
    (w, h) => [
      dot(h * 0.2, h / 2, h * 0.2),
      ...[0.14, 0.5, 0.86].flatMap(f => {
        const [x0, y0, x1, y1] = [h * 0.4, h / 2, w - h * 0.28, h * f]
        const n = Math.hypot(x1 - x0, y1 - y0)
        const [ux, uy] = [(x1 - x0) / n, (y1 - y0) / n]
        return [
          line([x0 + ux * 4, y0 + uy * 4], [x1 - ux * 4, y1 - uy * 4]),
          line([x1 - ux * 12 - uy * 4, y1 - uy * 12 + ux * 4], [x1 - ux * 4, y1 - uy * 4], [x1 - ux * 12 + uy * 4, y1 - uy * 12 - ux * 4]),
          dot(w - h * 0.14, h * f, h * 0.13),
        ]
      }),
    ],
    'pubsub sns fanout broadcast',
  ),
  message: picture('Messaging', 'Message', 'a message or an email', [104, 72], (w, h) => [box(0, 0, w, h, 8), line([4, 5], [w / 2, h * 0.58], [w - 4, 5])], 'email envelope mail'),
  event: picture('Messaging', 'Event', 'an event or a trigger', [84, 84], (w, h) => [oval(0, 0, w, h), ...MARKS.bolt(w * 0.26, h * 0.22, h * 0.56)], 'trigger webhook signal bolt'),
  bell: picture(
    'Messaging',
    'Notification',
    'a notification or an alert',
    [80, 88],
    (w, h) => [
      line([0, h * 0.78], [w, h * 0.78]),
      curve([
        [0, h * 0.78],
        [w * 0.13, h * 0.62],
        [w * 0.17, h * 0.36],
        [w * 0.31, h * 0.13],
        [w / 2, h * 0.07],
        [w * 0.69, h * 0.13],
        [w * 0.83, h * 0.36],
        [w * 0.87, h * 0.62],
        [w, h * 0.78],
      ]),
      curve(arc(w / 2, h * 0.8, w * 0.14, h * 0.17, 0, 180, 5)),
      line([w / 2, h * 0.07], [w / 2, 0]),
    ],
    'alert push alarm',
  ),
  chat: picture(
    'Messaging',
    'Chat',
    'a conversation',
    [112, 84],
    (w, h) => [
      line(
        [w * 0.05, 0],
        [w * 0.62, 0],
        [w * 0.67, h * 0.07],
        [w * 0.67, h * 0.46],
        [w * 0.62, h * 0.53],
        [w * 0.28, h * 0.53],
        [w * 0.14, h * 0.72],
        [w * 0.15, h * 0.53],
        [w * 0.05, h * 0.53],
        [0, h * 0.46],
        [0, h * 0.07],
        [w * 0.05, 0],
      ),
      line(
        [w * 0.76, h * 0.3],
        [w * 0.95, h * 0.3],
        [w, h * 0.37],
        [w, h * 0.74],
        [w * 0.95, h * 0.81],
        [w * 0.88, h * 0.81],
        [w * 0.89, h],
        [w * 0.75, h * 0.81],
        [w * 0.4, h * 0.81],
        [w * 0.35, h * 0.74],
        [w * 0.35, h * 0.62],
      ),
    ],
    'conversation bubbles support slack',
  ),
} satisfies Record<string, Shape>

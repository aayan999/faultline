import type { Topology } from './types';

export interface Template { id: string; name: string; description: string; topology: Topology }

const n = (id: string, label: string, kind: Topology['nodes'][number]['kind'], x: number, y: number,
  replicas: number, capacity: number, load: number, criticality: number) =>
  ({ id, label, kind, x, y, replicas, capacity, load, criticality });
const e = (id: string, source: string, target: string, sync = true, label?: string) =>
  ({ id, source, target, sync, label });

export const TEMPLATES: Template[] = [
  {
    id: 'commerce',
    name: 'Commerce platform',
    description: 'Storefront, checkout, payments and fulfilment. The classic revenue path with one very tired database.',
    topology: {
      nodes: [
        n('web', 'Web storefront', 'client', 90, 210, 1, 4000, 2100, 5),
        n('mobile', 'Mobile app', 'client', 90, 420, 1, 3000, 1300, 4),
        n('gw', 'API gateway', 'gateway', 300, 315, 3, 2500, 3400, 5),
        n('catalog', 'Catalog service', 'service', 520, 130, 3, 1200, 1900, 3),
        n('checkout', 'Checkout service', 'service', 520, 315, 2, 700, 980, 5),
        n('orders', 'Order service', 'service', 520, 500, 2, 600, 640, 4),
        n('cache', 'Redis cache', 'cache', 740, 130, 2, 6000, 4200, 3),
        n('db', 'Postgres primary', 'database', 760, 330, 1, 1600, 1350, 5),
        n('queue', 'Fulfilment queue', 'queue', 740, 520, 2, 3000, 800, 3),
        n('payments', 'Payment provider', 'external', 980, 250, 1, 900, 520, 5),
        n('warehouse', 'Warehouse API', 'external', 980, 520, 1, 400, 210, 2),
      ],
      edges: [
        e('e1', 'web', 'gw'), e('e2', 'mobile', 'gw'),
        e('e3', 'gw', 'catalog'), e('e4', 'gw', 'checkout'), e('e5', 'gw', 'orders'),
        e('e6', 'catalog', 'cache'), e('e7', 'catalog', 'db'),
        e('e8', 'checkout', 'db'), e('e9', 'checkout', 'payments'),
        e('e10', 'orders', 'db'), e('e11', 'orders', 'queue', false),
        e('e12', 'queue', 'warehouse', false),
      ],
    },
  },
  {
    id: 'chat',
    name: 'Realtime chat',
    description: 'WebSocket fan-out, presence and media. Built to survive deploys, less sure about its presence store.',
    topology: {
      nodes: [
        n('clients', 'Chat clients', 'client', 90, 315, 1, 20000, 12000, 5),
        n('edge', 'Edge balancer', 'gateway', 300, 315, 4, 8000, 12000, 5),
        n('ws', 'Socket servers', 'service', 520, 180, 6, 4000, 15000, 5),
        n('api', 'Chat API', 'service', 520, 450, 4, 1500, 3800, 4),
        n('presence', 'Presence store', 'cache', 760, 120, 1, 9000, 7200, 4),
        n('bus', 'Message bus', 'queue', 760, 315, 3, 10000, 9000, 5),
        n('history', 'History database', 'database', 760, 510, 2, 2200, 2600, 4),
        n('media', 'Media storage', 'external', 980, 450, 1, 5000, 1800, 2),
        n('push', 'Push provider', 'external', 980, 180, 1, 3000, 900, 3),
      ],
      edges: [
        e('e1', 'clients', 'edge'), e('e2', 'edge', 'ws'), e('e3', 'edge', 'api'),
        e('e4', 'ws', 'presence'), e('e5', 'ws', 'bus', false), e('e6', 'api', 'history'),
        e('e7', 'api', 'bus', false), e('e8', 'api', 'media'), e('e9', 'bus', 'push', false),
      ],
    },
  },
  {
    id: 'fintech',
    name: 'Payments ledger',
    description: 'Money movement with strict consistency. Small, careful, and one synchronous bank call from trouble.',
    topology: {
      nodes: [
        n('partners', 'Partner APIs', 'client', 90, 315, 1, 2000, 850, 5),
        n('gw', 'API gateway', 'gateway', 300, 315, 2, 1200, 850, 5),
        n('auth', 'Auth service', 'service', 520, 140, 3, 900, 1500, 5),
        n('ledger', 'Ledger service', 'service', 520, 330, 2, 500, 720, 5),
        n('risk', 'Risk checks', 'service', 520, 520, 2, 600, 640, 4),
        n('ledgerdb', 'Ledger database', 'database', 770, 330, 2, 900, 1100, 5),
        n('audit', 'Audit queue', 'queue', 770, 540, 2, 4000, 700, 3),
        n('bank', 'Bank rails', 'external', 990, 250, 1, 350, 300, 5),
        n('kyc', 'KYC provider', 'external', 990, 470, 1, 200, 90, 3),
      ],
      edges: [
        e('e1', 'partners', 'gw'), e('e2', 'gw', 'auth'), e('e3', 'gw', 'ledger'),
        e('e4', 'ledger', 'ledgerdb'), e('e5', 'ledger', 'bank'), e('e6', 'ledger', 'risk'),
        e('e7', 'risk', 'kyc'), e('e8', 'ledger', 'audit', false), e('e9', 'auth', 'ledgerdb'),
      ],
    },
  },
  {
    id: 'blank',
    name: 'Blank canvas',
    description: 'Three components and a question. Model the system only you understand.',
    topology: {
      nodes: [
        n('users', 'Users', 'client', 120, 315, 1, 2000, 600, 5),
        n('api', 'API service', 'service', 470, 315, 2, 800, 600, 5),
        n('db', 'Database', 'database', 820, 315, 1, 1000, 550, 5),
      ],
      edges: [e('e1', 'users', 'api'), e('e2', 'api', 'db')],
    },
  },
];

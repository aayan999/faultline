import { NextResponse } from 'next/server';
import { crossOriginRejection } from '@/lib/security';
import { currentUser, getProject, listRuns, rateLimit, saveRun } from '@/lib/server';
import { simulate, validateTopology } from '@/lib/simulation';
import type { SimulationInput } from '@/lib/types';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { id } = await params;
  if (!(await getProject(user.id, id))) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ runs: await listRuns(user.id, id) });
}

export async function POST(req: Request, { params }: Ctx) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  if (!(await rateLimit(`run:${user.id}`, 60, 60_000)))
    return NextResponse.json({ error: 'Simulation rate limit reached. Wait a minute.' }, { status: 429 });
  const { id } = await params;
  const project = await getProject(user.id, id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const problem = validateTopology(project.topology);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  const body = await req.json().catch(() => null);
  const input: SimulationInput = {
    originId: String(body?.originId ?? ''),
    intensity: Number(body?.intensity ?? 1),
    runs: Number(body?.runs ?? 500),
    durationMinutes: Number(body?.durationMinutes ?? 60),
    costPerMinute: Number(body?.costPerMinute ?? 500),
    seed: Number.isFinite(Number(body?.seed)) ? Number(body.seed) : 42,
  };
  if (!project.topology.nodes.some((n) => n.id === input.originId))
    return NextResponse.json({ error: 'Choose a component where the failure starts.' }, { status: 400 });
  if (!Number.isFinite(input.runs))
    return NextResponse.json({ error: 'Runs must be a number.' }, { status: 400 });
  if (!(input.intensity > 0 && input.intensity <= 1))
    return NextResponse.json({ error: 'Intensity must be between 0 and 1.' }, { status: 400 });
  if (!(input.durationMinutes > 0 && input.durationMinutes <= 10080))
    return NextResponse.json({ error: 'Duration must be 1 minute to 7 days.' }, { status: 400 });
  if (!(input.costPerMinute >= 0 && input.costPerMinute <= 10_000_000))
    return NextResponse.json({ error: 'Cost per minute is out of range.' }, { status: 400 });
  const result = simulate(project.topology, input);
  const run = await saveRun(user.id, id, result);
  return NextResponse.json({ run }, { status: 201 });
}

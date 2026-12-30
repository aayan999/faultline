import { NextResponse } from 'next/server';
import { createProject, currentUser, listProjects } from '@/lib/server';
import { validateTopology } from '@/lib/simulation';
import { TEMPLATES } from '@/lib/templates';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  return NextResponse.json({ projects: await listProjects(user.id) });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const template = TEMPLATES.find((t) => t.id === body?.templateId);
  const name = String(body?.name ?? template?.name ?? '').trim();
  const description = String(body?.description ?? template?.description ?? '').trim();
  const topology = body?.topology ?? template?.topology;
  if (name.length < 2 || name.length > 80) return NextResponse.json({ error: 'Project name must be 2 to 80 characters.' }, { status: 400 });
  const problem = validateTopology(topology);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  return NextResponse.json({ project: await createProject(user.id, name, description.slice(0, 300), topology) }, { status: 201 });
}

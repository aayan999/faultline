import { NextResponse } from 'next/server';
import { crossOriginRejection } from '@/lib/security';
import { currentUser, deleteProject, getProject, updateProject } from '@/lib/server';
import { sanitizeTopology, validateTopology } from '@/lib/simulation';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const project = await getProject(user.id, (await params).id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ project });
}

export async function PUT(req: Request, { params }: Ctx) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const patch: Record<string, unknown> = {};
  if (body?.name !== undefined) {
    if (typeof body.name !== 'string')
      return NextResponse.json({ error: 'Project name must be text.' }, { status: 400 });
    const name = body.name.trim();
    if (name.length < 2 || name.length > 80) return NextResponse.json({ error: 'Project name must be 2 to 80 characters.' }, { status: 400 });
    patch.name = name;
  }
  if (body?.description !== undefined) {
    if (typeof body.description !== 'string')
      return NextResponse.json({ error: 'Description must be text.' }, { status: 400 });
    patch.description = body.description.slice(0, 300);
  }
  if (body?.topology !== undefined) {
    const problem = validateTopology(body.topology);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
    patch.topology = sanitizeTopology(body.topology);
  }
  const project = await updateProject(user.id, (await params).id, patch);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ project });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const rejected = crossOriginRejection(req); if (rejected) return rejected;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  if (!(await deleteProject(user.id, (await params).id)))
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

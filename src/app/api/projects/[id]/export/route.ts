import { NextResponse } from 'next/server';
import { currentUser, getProject, listRuns } from '@/lib/server';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
export async function GET(_req: Request, { params }: Ctx) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { id } = await params;
  const project = await getProject(user.id, id);
  if (!project) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  const report = { exportedAt: new Date().toISOString(), tool: 'Faultline', project, runs: await listRuns(user.id, id, 50) };
  return new NextResponse(JSON.stringify(report, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="faultline-${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json"`,
    },
  });
}

import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { message, branch } = body;

    const commitMsg = message || `Auto-push from Squeeze Pro Elite - ${new Date().toISOString()}`;
    const targetBranch = branch || 'main';

    const cwd = '/home/z/my-project';

    // Check if git is initialized
    try {
      await execAsync('git rev-parse --is-inside-work-tree', { cwd });
    } catch {
      await execAsync('git init', { cwd });
    }

    // Stage all changes
    await execAsync('git add -A', { cwd });

    // Commit
    try {
      await execAsync(`git commit -m "${commitMsg.replace(/"/g, '\\"')}"`, { cwd });
    } catch (e) {
      const err = e as { stderr?: string };
      if (err.stderr?.includes('nothing to commit')) {
        return NextResponse.json({ success: true, message: 'No changes to commit' });
      }
      throw e;
    }

    // Push
    try {
      await execAsync(`git push origin ${targetBranch}`, { cwd, timeout: 30000 });
    } catch (e) {
      const err = e as { stderr?: string };
      if (err.stderr?.includes('No such remote')) {
        return NextResponse.json({
          success: false,
          message: 'No GitHub remote configured. Please run:\ngit remote add origin <your-repo-url>\ngit push -u origin main',
          error: 'NO_REMOTE',
        });
      }
      throw e;
    }

    return NextResponse.json({ success: true, message: 'Pushed to GitHub successfully!' });
  } catch (error) {
    console.error('Git push error:', error);
    const err = error as { stderr?: string; message?: string };
    return NextResponse.json({
      success: false,
      message: `Push failed: ${err.stderr || err.message || 'Unknown error'}`,
    }, { status: 500 });
  }
}

export async function GET() {
  try {
    const cwd = '/home/z/my-project';
    const { stdout: status } = await execAsync('git status --short', { cwd });
    const { stdout: branch } = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd });
    let remote = 'none';
    try {
      const { stdout: rem } = await execAsync('git remote get-url origin', { cwd });
      remote = rem.trim();
    } catch {}

    return NextResponse.json({
      branch: branch.trim(),
      remote,
      changes: status.trim().split('\n').filter(Boolean).length,
    });
  } catch {
    return NextResponse.json({ branch: 'unknown', remote: 'none', changes: 0 });
  }
}

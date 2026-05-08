import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const cwd = '/home/z/my-project';

async function ensureGitConfig() {
  // Ensure git user is configured for commits
  try {
    const { stdout: name } = await execAsync('git config user.name', { cwd });
    if (!name.trim()) throw new Error();
  } catch {
    await execAsync('git config user.name "Squeeze Pro Elite"', { cwd });
  }
  try {
    const { stdout: email } = await execAsync('git config user.email', { cwd });
    if (!email.trim()) throw new Error();
  } catch {
    await execAsync('git config user.email "dev@squeezepro.dev"', { cwd });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { message } = body;

    const commitMsg = message || `Auto-push from Squeeze Pro Elite - ${new Date().toISOString()}`;

    // Ensure git is initialized
    try {
      await execAsync('git rev-parse --is-inside-work-tree', { cwd });
    } catch {
      await execAsync('git init -b main', { cwd });
    }

    await ensureGitConfig();

    // Stage all changes
    await execAsync('git add -A', { cwd });

    // Commit
    try {
      await execAsync(`git commit -m "${commitMsg.replace(/"/g, '\\"')}"`, { cwd });
    } catch (e) {
      const err = e as { stderr?: string };
      if (err.stderr?.includes('nothing to commit')) {
        return NextResponse.json({ success: true, message: 'Already up to date' });
      }
      throw e;
    }

    // Try push — if no remote, just return committed success
    let hasRemote = false;
    try {
      const { stdout } = await execAsync('git remote get-url origin', { cwd });
      if (stdout.trim()) hasRemote = true;
    } catch {}

    if (!hasRemote) {
      return NextResponse.json({
        success: true,
        message: 'Committed locally (no remote set)',
      });
    }

    // Push
    try {
      await execAsync('git push origin main', { cwd, timeout: 30000 });
      return NextResponse.json({ success: true, message: 'Pushed to GitHub!' });
    } catch (e) {
      const err = e as { stderr?: string };
      const errMsg = err.stderr || err.message || 'Unknown error';
      if (errMsg.includes('Authentication failed') || errMsg.includes('403') || errMsg.includes('permission')) {
        return NextResponse.json({ success: false, message: 'Auth failed — configure GitHub credentials' });
      }
      throw e;
    }
  } catch (error) {
    console.error('Git push error:', error);
    const err = error as { stderr?: string; message?: string };
    return NextResponse.json({
      success: false,
      message: `Push failed: ${(err.stderr || err.message || 'Unknown error').slice(0, 80)}`,
    }, { status: 500 });
  }
}

export async function GET() {
  try {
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

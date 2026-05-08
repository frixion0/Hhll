import { NextRequest, NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);
const cwd = '/home/z/my-project';

async function ensureGitConfig() {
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
    const { token, repoName, visibility, message } = body;

    if (!token || !repoName) {
      return NextResponse.json({ success: false, message: 'Token and repo name are required' }, { status: 400 });
    }

    const vis = visibility || 'public';
    const commitMsg = message || `Auto-push from Squeeze Pro Elite - ${new Date().toISOString()}`;

    // Ensure git is initialized
    try {
      await execAsync('git rev-parse --is-inside-work-tree', { cwd });
    } catch {
      await execAsync('git init -b main', { cwd });
    }

    await ensureGitConfig();

    // Create repo on GitHub
    const ghRes = await fetch('https://api.github.com/user/repos', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: repoName,
        description: 'Squeeze Pro Elite - Crypto Screener',
        private: vis === 'private',
        auto_init: false,
      }),
    });

    if (!ghRes.ok) {
      const errData = await ghRes.json().catch(() => ({}));
      if (ghRes.status === 422 && errData.errors?.[0]?.message?.includes('already exists')) {
        // Repo already exists — just push
      } else if (ghRes.status === 401) {
        return NextResponse.json({ success: false, message: 'Invalid or expired token. Check GitHub → Settings → Developer settings → Personal access tokens' });
      } else if (ghRes.status === 403) {
        return NextResponse.json({ success: false, message: 'Token does not have repo creation permission. Use a token with "repo" scope.' });
      } else {
        return NextResponse.json({ success: false, message: `GitHub error: ${errData.message || ghRes.status}` });
      }
    }

    // Get username
    let username = '';
    const userRes = await fetch('https://api.github.com/user', {
      headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github.v3+json' },
    });
    if (userRes.ok) {
      const userData = await userRes.json();
      username = userData.login || '';
    }
    if (!username) {
      // Fallback: extract from git config or use token
      username = 'user';
    }

    // Set remote with token auth
    const remoteUrl = `https://x-access-token:${token}@github.com/${username}/${repoName}.git`;
    try {
      await execAsync(`git remote set-url origin ${remoteUrl}`, { cwd });
    } catch {
      await execAsync(`git remote add origin ${remoteUrl}`, { cwd });
    }

    // Stage all
    await execAsync('git add -A', { cwd });

    // Commit (skip if nothing to stage, but still attempt push for unpushed commits)
    let hadNewCommit = false;
    try {
      await execAsync(`git commit -m "${commitMsg.replace(/"/g, '\\"')}"`, { cwd });
      hadNewCommit = true;
    } catch (e) {
      const err = e as { stderr?: string; stdout?: string };
      const output = (err.stderr || '') + (err.stdout || '');
      if (!output.includes('nothing to commit')) {
        throw e;
      }
      // Nothing new to commit — continue to push step (may have unpushed commits)
    }

    // Push (always attempt — handles first push, new commits, or already-up-to-date)
    try {
      await execAsync('git push -u origin main', { cwd, timeout: 60000 });
      return NextResponse.json({
        success: true,
        message: hadNewCommit
          ? `✓ Pushed to github.com/${username}/${repoName}`
          : `✓ Pushed to github.com/${username}/${repoName} (no new changes, synced existing commits)`,
      });
    } catch (e) {
      const err = e as { stderr?: string; stdout?: string };
      const msg = (err.stderr || err.stdout || (e as Error).message || 'Unknown error');
      if (msg.includes('already up to date') || msg.includes('Everything up-to-date')) {
        return NextResponse.json({ success: true, message: `✓ Already up to date on github.com/${username}/${repoName}` });
      }
      if (msg.includes('403') || msg.includes('Authentication failed')) {
        return NextResponse.json({ success: false, message: 'Push auth failed — token may lack "repo" scope' });
      }
      return NextResponse.json({ success: false, message: `Push failed: ${msg.slice(0, 120)}` });
    }
  } catch (error) {
    console.error('Git push error:', error);
    return NextResponse.json({
      success: false,
      message: `Error: ${((error as Error).message || 'Unknown').slice(0, 120)}`,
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


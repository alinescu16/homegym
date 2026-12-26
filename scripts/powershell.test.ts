import { spawnSync } from 'node:child_process';
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

const names = readdirSync('scripts').filter((name) => name.endsWith('.ps1'));
const PWSH = process.env.PWSH ?? '';
const ANALYZER = process.env.PSSCRIPTANALYZER ?? '';

test('the three scripts are there', () => {
	expect(names.sort()).toEqual(['setup.ps1', 'uninstall.ps1', 'update.ps1']);
});

describe.each(names)('%s', (name) => {
	const bytes = readFileSync(join('scripts', name));
	const text = bytes.toString('utf8');

	test('Windows PowerShell reads it as UTF-8', () => {
		expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});

	test('nothing that must not be there', () => {
		// `npm` alone is a script, which a new Windows refuses to run.
		expect(text).not.toMatch(/\bnpm\b(?!\.cmd)/);
		expect(text).not.toMatch(/funnel|runas|RunLevel Highest/i);
		expect(text).not.toMatch(/MEDIA_DIR|Remove-Item|git (clean|reset|clone)/i);
		// With `Stop`, 5.1 takes a program's redirected warnings for failures.
		expect(text).not.toMatch(/2>/);
	});
});

const pwsh = (command: string, more: Record<string, string> = {}) =>
	spawnSync(PWSH, ['-NoProfile', '-NonInteractive', '-Command', command], {
		encoding: 'utf8',
		env: { ...process.env, ...more }
	});

describe.skipIf(!PWSH)('in PowerShell', () => {
	test.each(names)('%s has no parse errors', (name) => {
		const { stdout } = pwsh(
			`$e = $null; [void][Management.Automation.Language.Parser]::ParseFile('${resolve('scripts', name)}', [ref]$null, [ref]$e); $e.Count`
		);
		expect(stdout.trim()).toBe('0');
	});

	const analyze = (file: string) =>
		pwsh(
			`Import-Module '${ANALYZER}'
			Invoke-ScriptAnalyzer -Path '${file}' -Settings @{ Rules = @{ PSUseCompatibleSyntax = @{ Enable = $true; TargetVersions = @('5.1') } } } |
				Where-Object { $_.Severity -eq 'Error' -or $_.RuleName -eq 'PSUseCompatibleSyntax' } |
				ForEach-Object { "$($_.RuleName) $($_.Line) $($_.Message)" }
			'done'`
		).stdout.trim();
	test.skipIf(!ANALYZER)('all is known to 5.1', { timeout: 60_000 }, () => {
		for (const name of names) expect(analyze(resolve('scripts', name))).toBe('done');
		const folder = mkdtempSync(join(tmpdir(), 'homegym-ps-'));
		writeFileSync(join(folder, 'new.ps1'), '$a = $b ?? 1');
		expect(analyze(join(folder, 'new.ps1'))).toContain('PSUseCompatibleSyntax');
		rmSync(folder, { recursive: true });
	});

	describe('run whole, with stand-ins for Windows', { timeout: 30_000 }, () => {
		let root: string;
		let record: string;
		beforeEach(() => {
			root = join(mkdtempSync(join(tmpdir(), 'homegym-ps-')), 'My Gym');
			record = join(root, 'record.txt');
			mkdirSync(join(root, 'scripts'), { recursive: true });
			for (const name of names) copyFileSync(join('scripts', name), join(root, 'scripts', name));
			for (const name of ['setup', 'service', 'update']) {
				writeFileSync(
					join(root, 'scripts', `${name}.mjs`),
					`import { appendFileSync } from 'node:fs';
					const words = ['${name}', ...process.argv.slice(2)].join(' ');
					appendFileSync(${JSON.stringify(record)}, words + '\\n');
					if (words === process.env.FAILS) process.exit(1);`
				);
			}
			writeFileSync(
				join(root, 'stub.ps1'),
				`\uFEFFfunction Add-Record($text) { Add-Content -LiteralPath $env:RECORD -Value $text }
				function npm.cmd {
					Add-Record "npm $args"
					$global:LASTEXITCODE = [int]("npm $args" -eq $env:FAILS)
				}
				function New-ScheduledTaskAction { param($Execute, $Argument, $WorkingDirectory) "$Execute|$Argument|$WorkingDirectory" }
				function New-ScheduledTaskTrigger { param([switch]$AtLogOn, $User) "logon $AtLogOn" }
				function New-ScheduledTaskPrincipal { param($UserId, $LogonType, $RunLevel) "$LogonType $RunLevel" }
				function New-ScheduledTaskSettingsSet { param([switch]$AllowStartIfOnBatteries, [switch]$DontStopIfGoingOnBatteries, [switch]$StartWhenAvailable, $MultipleInstances, $ExecutionTimeLimit) "$AllowStartIfOnBatteries $DontStopIfGoingOnBatteries $ExecutionTimeLimit" }
				function Register-ScheduledTask {
					param($TaskName, $Action, $Trigger, $Principal, $Settings, [switch]$Force)
					if ($env:FAILS -eq 'register') { throw 'Access is denied.' }
					Add-Record "register $TaskName|$Action|$Trigger|$Principal|$Settings|$Force"
				}
				function Get-ScheduledTask { param($TaskName) if ($env:TASK) { 'task' } }
				function Unregister-ScheduledTask { param($TaskName, [switch]$Confirm) Add-Record "unregister $TaskName $Confirm" }
				`
			);
		});
		afterEach(() => rmSync(join(root, '..'), { recursive: true, force: true }));

		const run = (script: string, more: Record<string, string> = {}, words = '') => {
			const { status, stdout, stderr } = pwsh(
				`. '${join(root, 'stub.ps1')}'; & '${join(root, 'scripts', script)}' ${words}; exit $LASTEXITCODE`,
				{ RECORD: record, FAILS: '', TASK: '', USERDOMAIN: 'PC', USERNAME: 'x', ...more }
			);
			const did = existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n') : [];
			return { status, output: stdout + stderr, did };
		};

		test('setup, in order', () => {
			const { status, did, output } = run('setup.ps1', { SystemRoot: 'C:\\Windows' });
			expect(output).not.toMatch(/Exception|not recognized/);
			expect(status).toBe(0);
			expect(did.map((line) => line.split('|')[0])).toEqual([
				'setup check',
				'service stop',
				'npm ci',
				'npm run build',
				'register HomeGym',
				'service start',
				'setup finish'
			]);
			const [, program, words, folder, trigger, principal, settings, force] = did[4].split('|');
			expect(program).toContain('conhost.exe');
			// `Join-Path` keeps the `\\` that Windows wants.
			expect(words.replaceAll('\\', '/')).toBe(
				`--headless "${process.execPath}" "${root}/scripts/launcher.mjs"`
			);
			expect(folder).toBe(root);
			expect([trigger, principal, settings, force]).toEqual([
				'logon True',
				'Interactive Limited',
				'True True 00:00:00',
				'True'
			]);
		});

		test('setup again, over a build: the update does what can fail', () => {
			mkdirSync(join(root, 'build'));
			writeFileSync(join(root, 'build', 'index.js'), '');
			const steps = ['setup check', 'register HomeGym', 'update --rebuild', 'setup finish'];
			const names = (did: string[]) => did.map((line) => line.split('|')[0]);
			const { status, did } = run('setup.ps1');
			expect(status).toBe(0);
			expect(names(did)).toEqual(steps);
			rmSync(record);
			const failed = run('setup.ps1', { FAILS: 'update --rebuild' });
			expect(failed.status).toBe(1);
			expect(names(failed.did)).toEqual(steps.slice(0, 3));
		});

		test('the encoding of the window is put back', () => {
			const { stdout } = pwsh(
				`. '${join(root, 'stub.ps1')}'
				[Console]::OutputEncoding = [Text.Encoding]::GetEncoding(28591)
				& '${join(root, 'scripts', 'setup.ps1')}'
				"code page $([Console]::OutputEncoding.CodePage)"`,
				{ RECORD: record, FAILS: '', TASK: '', USERDOMAIN: 'PC', USERNAME: 'x' }
			);
			expect(stdout).toContain('code page 28591');
		});

		test('setup with -Tailscale', () => {
			expect(run('setup.ps1', {}, '-Tailscale').did.at(-1)).toBe('setup finish --tailscale');
		});

		test.each([
			['setup check', 1],
			['service stop', 2],
			['npm ci', 3],
			['npm run build', 4],
			['register', 4],
			['service start', 6]
		])('setup stops at a failed "%s"', (FAILS, count) => {
			const { status, did, output } = run('setup.ps1', { FAILS });
			expect(status).toBe(1);
			expect(did).toHaveLength(count);
			expect(output.trim()).not.toBe('');
			if (FAILS === 'register') expect(output).toContain('Access is denied.');
		});

		test('update gives a whole path and its result', () => {
			expect(run('update.ps1')).toMatchObject({ status: 0, did: ['update'] });
			rmSync(record);
			writeFileSync(join(root, 'nou nou.bundle'), '');
			const file = join(root, 'nou nou.bundle');
			expect(run('update.ps1', {}, `'${file}'`).did).toEqual([`update ${file}`]);
			expect(run('update.ps1', { FAILS: 'update' }).status).toBe(1);
		});

		test('uninstall stops, takes the task away and says where the data is', () => {
			expect(run('uninstall.ps1', { TASK: '1' })).toMatchObject({
				status: 0,
				did: ['service stop', 'unregister HomeGym False', 'setup uninstalled']
			});
			rmSync(record);
			expect(run('uninstall.ps1').did).toEqual(['service stop', 'setup uninstalled']);
			rmSync(record);
			expect(run('uninstall.ps1', { TASK: '1', FAILS: 'service stop' })).toMatchObject({
				status: 1,
				did: ['service stop']
			});
		});
	});
});

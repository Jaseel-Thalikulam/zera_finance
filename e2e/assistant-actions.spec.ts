import { test, expect } from '@playwright/test';

test.describe('Phase 8.5 Assistant Action Approval & Execution E2E', () => {
  test('Full NL action draft, review, reject, approve, execute, and security checks', async ({
    page,
    request,
  }) => {
    const email = `e2e_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    // 1. Register isolated test user via API and capture session cookie
    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E Tester',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    // Create checking account and Food category for the test user
    const accRes = await request.post('/api/v1/accounts', {
      data: {
        name: 'E2E Checking',
        accountType: 'BANK_ACCOUNT',
        currency: 'INR',
        openingBalance: '50000',
      },
    });
    expect(accRes.ok()).toBeTruthy();
    const accJson = await accRes.json();
    const accountId =
      accJson.data?.account?._id ??
      accJson.data?.account?.id ??
      accJson.data?._id ??
      accJson.data?.id;

    const catRes = await request.post('/api/v1/categories', {
      data: {
        name: 'Food',
        type: 'EXPENSE',
      },
    });
    expect(catRes.ok()).toBeTruthy();
    const catJson = await catRes.json();
    const categoryId =
      catJson.data?.category?._id ??
      catJson.data?.category?.id ??
      catJson.data?._id ??
      catJson.data?.id;

    // 2. Log in through the browser UI
    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard|\/assistant/);

    // 3. Open /assistant
    await page.goto('/assistant');
    await expect(page.getByRole('heading', { name: 'AI Financial Assistant' })).toBeVisible();

    // 4. Send a natural-language action request (Create Food budget)
    const composer = page.getByPlaceholder(/Ask about spending comparisons/i);
    await composer.fill('Create a monthly Food budget of ₹8,000');
    await page.getByRole('button', { name: 'Send' }).click();

    // 5. Verify action draft card appears with Awaiting Approval status
    await expect(page.getByText('Create Food Monthly Budget')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Awaiting Approval').first()).toBeVisible();

    // 6. Review proposed values
    await page.getByText(/Review Proposal Details/i).first().click();
    await expect(page.getByText(/Supporting Evidence:/i).first()).toBeVisible();

    // 7. Reject this first action
    await page.getByRole('button', { name: 'Reject' }).first().click();
    await expect(page.getByText('Rejected').first()).toBeVisible();

    // 8. Send another NL action request (Record expense)
    await composer.fill('Record an expense of ₹1,500 for Food');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Record Expense: INR 1500')).toBeVisible({ timeout: 15000 });

    // Verify Execute button is NOT shown before approval
    await expect(page.getByRole('button', { name: 'Execute Approved Action' })).toHaveCount(0);

    // 9. Approve the action & verify approval does NOT execute it yet
    await page.getByRole('button', { name: 'Approve Action' }).first().click();
    await expect(page.getByText('Approved (Ready)').first()).toBeVisible();

    const txBeforeExec = await request.get('/api/v1/transactions');
    const txBeforeJson = await txBeforeExec.json();
    expect(txBeforeJson.data.transactions.length).toBe(0);

    // 10. Explicitly execute the approved action
    await page.getByRole('button', { name: 'Execute Approved Action' }).first().click();
    await expect(page.getByText('Backend Execution Confirmed').first()).toBeVisible({
      timeout: 15000,
    });

    // 11. Verify financial record was created exactly once
    const txAfterExec = await request.get('/api/v1/transactions');
    const txAfterJson = await txAfterExec.json();
    expect(txAfterJson.data.transactions.length).toBe(1);
    const rawAmount = txAfterJson.data.transactions[0].amount;
    const normalizedAmount =
      typeof rawAmount === 'object' && rawAmount !== null && '$numberDecimal' in rawAmount
        ? rawAmount.$numberDecimal
        : String(rawAmount);
    expect(normalizedAmount).toBe('1500');

    // 12. Verify duplicate execution attempt via API returns idempotently without creating a 2nd tx
    const actionsListRes = await request.get('/api/v1/ai/actions');
    const actionsListJson = await actionsListRes.json();
    const executedAction = actionsListJson.data.actions.find(
      (a: { actionType: string }) => a.actionType === 'RECORD_EXPENSE'
    );
    const dupExecRes = await request.post(`/api/v1/ai/actions/${executedAction.id}/execute`, {
      data: { expectedVersion: executedAction.version },
    });
    expect(dupExecRes.ok()).toBeTruthy();
    const txAfterDup = await (await request.get('/api/v1/transactions')).json();
    expect(txAfterDup.data.transactions.length).toBe(1);

    // 13. Verify unauthorized cross-user access is blocked
    const user2Email = `e2e_other_${Date.now()}@example.com`;
    const reg2 = await request.post('/api/v1/auth/register', {
      data: { name: 'Other User', email: user2Email, password, currency: 'INR' },
    });
    expect(reg2.ok()).toBeTruthy();
    const crossUserApprove = await request.post(
      `/api/v1/ai/actions/${executedAction.id}/approve`,
      { data: { expectedVersion: 1 } }
    );
    expect(crossUserApprove.status()).toBe(404);

    // Keep unused variables referenced cleanly
    expect(accountId).toBeTruthy();
    expect(categoryId).toBeTruthy();

    // 14. Verify provider error handling in the UI (general prompt with mock key)
    await composer.fill('What is my net worth trend?');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 15000 });
  });

  test('Phase 8.7.1 attachment upload, removal, validation, and cross-user isolation E2E', async ({
    page,
    request,
    browser,
  }) => {
    const email = `e2e_files_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E File Tester',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard|\/assistant/);

    await page.goto('/assistant');
    await expect(page.getByRole('heading', { name: 'AI Financial Assistant' })).toBeVisible();

    // 1. Upload CSV attachment via hidden file input and verify chip preview
    const fileInput = page.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'e2e-statement.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Date,Description,Amount\n2026-08-01,Rent,25000\n', 'utf8'),
    });

    await expect(page.getByText('e2e-statement.csv')).toBeVisible({ timeout: 10000 });

    // 2. Remove pending attachment chip
    await page.getByRole('button', { name: 'Remove e2e-statement.csv' }).click();
    await expect(page.getByText('e2e-statement.csv')).toBeHidden({ timeout: 10000 });

    // 3. Re-upload attachment and verify it persists in /api/v1/ai/files after reload
    await fileInput.setInputFiles({
      name: 'e2e-statement.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Date,Description,Amount\n2026-08-01,Rent,25000\n', 'utf8'),
    });
    await expect(page.getByText('e2e-statement.csv')).toBeVisible({ timeout: 10000 });

    await page.reload();
    const listRes = await page.request.get('/api/v1/ai/files');
    expect(listRes.ok()).toBeTruthy();
    const listJson = await listRes.json();
    const files = listJson.data?.files ?? [];
    expect(files.length).toBeGreaterThanOrEqual(1);
    const uploadedFileId = files[0].id;
    expect(files[0].originalFilename).toBe('e2e-statement.csv');

    // 4. Verify spoofed PDF upload is rejected with 400
    const spoofRes = await page.request.post('/api/v1/ai/files', {
      multipart: {
        file: {
          name: 'spoofed.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
        },
      },
    });
    expect(spoofRes.status()).toBe(400);

    // 5. Verify cross-user isolation in an isolated browser context
    const otherContext = await browser.newContext();
    try {
      const otherEmail = `e2e_other_${Date.now()}@example.com`;
      const regOther = await otherContext.request.post('/api/v1/auth/register', {
        data: {
          name: 'Other User',
          email: otherEmail,
          password,
          currency: 'INR',
        },
      });
      expect(regOther.ok()).toBeTruthy();

      const delOther = await otherContext.request.delete(`/api/v1/ai/files/${uploadedFileId}`);
      expect([403, 404]).toContain(delOther.status());

      const streamOther = await otherContext.request.post('/api/v1/ai/chat/stream', {
        data: {
          message: 'Summarize attached file',
          attachmentIds: [uploadedFileId],
        },
      });
      const streamBody = await streamOther.text();
      expect(!streamOther.ok() || /error|not found|access denied/i.test(streamBody)).toBeTruthy();
      expect(streamBody.includes('e2e-statement.csv')).toBeFalsy();
    } finally {
      await otherContext.close();
    }
  });

  test('Phase 8.8 voice UI controls, preference persistence, and voice API security E2E', async ({
    page,
    request,
  }) => {
    const email = `e2e_voice_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E Voice Tester',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard|\/assistant/);

    await page.goto('/assistant');
    await expect(page.getByRole('heading', { name: 'AI Financial Assistant' })).toBeVisible();

    // 1. Microphone button is visible and not auto-recording
    await expect(page.getByRole('button', { name: 'Record voice question' })).toBeVisible();
    await expect(page.getByText(/Recording…/)).toBeHidden();

    // 2. Voice output toggle persists across reload
    const voiceToggle = page.getByRole('button', { name: 'Toggle voice output' });
    await expect(voiceToggle).toHaveAttribute('aria-pressed', 'false');
    await voiceToggle.click();
    await expect(voiceToggle).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Toggle voice output' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 3. Voice API rejects invalid MIME type and unsupported TTS provider
    const badTranscribe = await page.request.post('/api/v1/ai/voice/transcribe', {
      multipart: {
        audio: {
          name: 'evil.html',
          mimeType: 'text/html',
          buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
        },
        durationSeconds: '3',
      },
    });
    expect(badTranscribe.status()).toBe(400);

    const badTts = await page.request.post('/api/v1/ai/voice/synthesize', {
      data: {
        text: 'Hello',
        provider: 'GEMINI',
      },
    });
    expect(badTts.status()).toBe(400);
  });

  test('Phase 8.9 realtime voice UI mode, provider capability rejection, and session cleanup E2E', async ({
    page,
    request,
  }) => {
    const email = `e2e_rt_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E Realtime Tester',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard|\/assistant/);

    await page.goto('/assistant');
    await expect(page.getByRole('heading', { name: 'AI Financial Assistant' })).toBeVisible();

    // 1. Both Phase 8.8 async controls and Phase 8.9 realtime button are visible
    await expect(page.getByRole('button', { name: 'Record voice question' })).toBeVisible();
    const startRtBtn = page.getByRole('button', { name: 'Start realtime voice conversation' });
    await expect(startRtBtn).toBeVisible();

    // 2. Unsupported realtime provider (GEMINI) is rejected with 400
    const badRtRes = await page.request.post('/api/v1/ai/realtime/sessions', {
      data: { provider: 'GEMINI' },
    });
    expect(badRtRes.status()).toBe(400);

    // 3. Opening Realtime Voice Mode shows explicit user-gesture permission prompt (Start Voice Session)
    await startRtBtn.click();
    const rtRegion = page.getByRole('region', { name: 'Realtime voice conversation' });
    await expect(rtRegion).toBeVisible();
    await expect(rtRegion.getByRole('button', { name: 'Start Voice Session' })).toBeVisible();
    await rtRegion.getByRole('button', { name: 'Close realtime voice panel' }).click();
    await expect(rtRegion).toBeHidden();
  });

  test('Phase 8.11.1 Light/Dark theme persistence, Settings page, and mobile responsiveness E2E', async ({
    page,
    request,
  }) => {
    const email = `e2e_theme_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E Theme Tester',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/);

    // 1. Default theme is Light (no .dark class on <html>)
    const hasDarkInitially = await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    );
    expect(hasDarkInitially).toBe(false);

    // 2. Toggle to Dark theme and verify persistence across reload
    await page.getByRole('button', { name: /Switch to dark theme/i }).click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains('dark'))
      )
      .toBe(true);
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains('dark'))
      )
      .toBe(true);

    // 3. Navigate to /settings and verify Workspace Settings + Theme Switcher
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Workspace Settings' })).toBeVisible();
    await page.getByRole('button', { name: /^Light/i }).click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains('dark'))
      )
      .toBe(false);

    // 4. Verify mobile viewport responsiveness & drawer navigation
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileMenuBtn = page.getByRole('button', { name: 'Toggle Navigation Menu' });
    await expect(mobileMenuBtn).toBeVisible();
    await mobileMenuBtn.click();
    await expect(page.getByRole('navigation', { name: 'Mobile Navigation' })).toBeVisible();
  });

  test('Phase 8.12 route-by-route Light/Dark UI audit & mobile overflow check E2E', async ({
    page,
    request,
  }) => {
    const email = `e2e_routes_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';

    await expect(page.goto('/login')).resolves.toBeTruthy();
    await expect(page.locator('h1')).toBeVisible();
    await page.goto('/register');
    await expect(page.locator('h1')).toBeVisible();

    const regRes = await request.post('/api/v1/auth/register', {
      data: {
        name: 'E2E Route Auditor',
        email,
        password,
        currency: 'INR',
      },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/);

    const routes = [
      '/dashboard',
      '/accounts',
      '/categories',
      '/transactions',
      '/budgets',
      '/recurring-transactions',
      '/subscriptions',
      '/loans',
      '/investments',
      '/assets',
      '/goals',
      '/intelligence',
      '/imports',
      '/assistant',
      '/settings',
    ];

    // Desktop Light Mode audit across all 15 authenticated routes (1280x800, 1440x900, 1920x1080)
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `Desktop Light horizontal overflow on ${route}`).toBeLessThanOrEqual(2);
    }

    // Verify 1440x900 and 1920x1080 desktop breakpoints on core pages
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ['/transactions', '/assistant', '/dashboard']) {
        await page.goto(route);
        await expect(page.locator('h1').first()).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow, `Desktop ${vp.width}x${vp.height} overflow on ${route}`).toBeLessThanOrEqual(2);
      }
    }
    await page.goto('/transactions');
    await page.screenshot({ path: 'test-results/phase813-transactions-light-1440.png', fullPage: false });
    await page.goto('/assistant');
    await page.screenshot({ path: 'test-results/phase813-assistant-light-1440.png', fullPage: false });

    // Switch to Dark Mode and verify key financial & AI routes on Mobile (390x844, 430x932)
    await page.goto('/settings');
    await page.getByRole('button', { name: /^Dark/i }).click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.classList.contains('dark'))
      )
      .toBe(true);

    await page.goto('/transactions');
    await page.screenshot({ path: 'test-results/phase813-transactions-dark-1440.png', fullPage: false });
    await page.goto('/assistant');
    await page.screenshot({ path: 'test-results/phase813-assistant-dark-1440.png', fullPage: false });

    for (const vp of [
      { width: 390, height: 844 },
      { width: 430, height: 932 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ['/dashboard', '/transactions', '/budgets', '/assistant', '/settings']) {
        await page.goto(route);
        await expect(page.locator('h1').first()).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        );
        expect(overflow, `Mobile ${vp.width}x${vp.height} Dark overflow on ${route}`).toBeLessThanOrEqual(2);
      }
    }
  });

  test('Phase 8.12 browser microphone denial handling & operational health endpoint E2E', async ({
    page,
    request,
  }) => {
    const livenessRes = await request.get('/api/v1/internal/health?mode=liveness');
    expect(livenessRes.status()).toBe(200);
    const livenessJson = await livenessRes.json();
    expect(livenessJson.data?.status).toBe('alive');

    const healthRes = await request.get('/api/v1/internal/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.data?.status).toBe('healthy');
    expect(healthJson.data?.database).toBe('connected');

    // Verify Permissions-Policy & CSP headers on /assistant, /dashboard, and /api/v1/ai/realtime/sessions
    for (const headerRoute of ['/assistant', '/dashboard']) {
      const docRes = await request.get(headerRoute);
      const permPolicy = docRes.headers()['permissions-policy'] || '';
      const csp = docRes.headers()['content-security-policy'] || '';
      expect(permPolicy, `Permissions-Policy on ${headerRoute}`).toContain('microphone=(self)');
      expect(permPolicy, `Permissions-Policy on ${headerRoute}`).not.toContain('microphone=()');
      expect(csp, `CSP connect-src on ${headerRoute}`).toContain('https://api.openai.com');
    }

    const email = `e2e_mic_${Date.now()}@example.com`;
    const password = 'E2ePassword!123';
    const regRes = await request.post('/api/v1/auth/register', {
      data: { name: 'E2E Mic Tester', email, password, currency: 'INR' },
    });
    expect(regRes.ok()).toBeTruthy();

    await page.addInitScript(() => {
      (window as unknown as { __micCallCount: number }).__micCallCount = 0;
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            (window as unknown as { __micCallCount: number }).__micCallCount += 1;
            const err = new Error('Permission denied');
            err.name = 'NotAllowedError';
            throw err;
          },
        },
      });
    });

    await page.goto('/login');
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/);

    await page.goto('/assistant');
    // Confirm zero automatic getUserMedia calls on page load
    const callsOnLoad = await page.evaluate(
      () => (window as unknown as { __micCallCount: number }).__micCallCount
    );
    expect(callsOnLoad).toBe(0);

    await page.getByRole('button', { name: 'Start realtime voice conversation' }).click();
    const rtRegion = page.getByRole('region', { name: 'Realtime voice conversation' });
    await expect(rtRegion).toBeVisible();

    await rtRegion.getByRole('button', { name: 'Start Voice Session' }).click();
    await expect(rtRegion.getByText(/Microphone access was denied/i)).toBeVisible();
    await expect(rtRegion.getByRole('button', { name: 'Retry Microphone Access' })).toBeVisible();

    const callsAfterFirstClick = await page.evaluate(
      () => (window as unknown as { __micCallCount: number }).__micCallCount
    );
    expect(callsAfterFirstClick).toBe(1);

    // Retry button must independently initiate a fresh getUserMedia request
    await rtRegion.getByRole('button', { name: 'Retry Microphone Access' }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __micCallCount: number }).__micCallCount
        )
      )
      .toBe(2);
  });
});

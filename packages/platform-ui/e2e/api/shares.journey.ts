import { test, expect } from '../helpers/test-fixtures';
import { agentStepWorkflow } from '../helpers/agent-step-runs';
import {
  OUTSIDER_NAMESPACE,
  TEST_ORG_HANDLE,
  apiKeyHeaders,
  sessionCookieHeaders,
  setupMultiNamespaceCallers,
  type MultiNamespaceFixture,
} from '../helpers/multi-namespace';

test.describe('resource shares API journey', () => {
  let callers: MultiNamespaceFixture;

  test.beforeAll(async () => {
    callers = await setupMultiNamespaceCallers();
  });

  test('sharing a private Skill makes it reachable for another workspace\'s workflow, and unsharing reverts it', async ({ request }) => {
    const member = sessionCookieHeaders(callers.member);
    const outsider = sessionCookieHeaders(callers.outsider);
    const stamp = Date.now();
    const skillName = `e2e-share-skill-${stamp}`;
    const workflowName = `e2e-share-skill-wd-${stamp}`;

    const createSkill = await request.post(`/api/skills?namespace=${OUTSIDER_NAMESPACE}`, {
      headers: outsider,
      data: { files: [{ path: 'SKILL.md', contents: `---\nname: ${skillName}\ndescription: Derive ADaM ADSL\n---\n` }] },
    });
    expect(createSkill.status(), await createSkill.text()).toBe(201);

    try {
      const refused = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(workflowName, {
          agent: { prompt: 'Map the data.', skills: [{ namespace: OUTSIDER_NAMESPACE, id: skillName }] },
        }),
      });
      expect(refused.status()).toBe(400);
      expect(await refused.text()).toContain(`skill '${OUTSIDER_NAMESPACE}/${skillName}' does not exist`);

      const forbiddenGrant = await request.post(`/api/skills/${skillName}/shares?namespace=${OUTSIDER_NAMESPACE}`, {
        headers: member,
        data: { targetNamespace: TEST_ORG_HANDLE },
      });
      // Anti-enumeration (ADR-0034 decision 3): a non-member sees the Skill as
      // missing, not forbidden — same as every other read.
      expect(forbiddenGrant.status()).toBe(404);

      const badTarget = await request.post(`/api/skills/${skillName}/shares?namespace=${OUTSIDER_NAMESPACE}`, {
        headers: outsider,
        data: { targetNamespace: `e2e-nonexistent-${stamp}` },
      });
      expect(badTarget.status()).toBe(400);

      const grant = await request.post(`/api/skills/${skillName}/shares?namespace=${OUTSIDER_NAMESPACE}`, {
        headers: outsider,
        data: { targetNamespace: TEST_ORG_HANDLE },
      });
      expect(grant.status(), await grant.text()).toBe(200);
      const { share } = (await grant.json()) as { share: { targetNamespace: string } };
      expect(share.targetNamespace).toBe(TEST_ORG_HANDLE);

      const listShares = await request.get(`/api/skills/${skillName}/shares?namespace=${OUTSIDER_NAMESPACE}`, { headers: outsider });
      expect(listShares.status(), await listShares.text()).toBe(200);
      expect(((await listShares.json()) as { shares: Array<{ targetNamespace: string }> }).shares.map((s) => s.targetNamespace))
        .toEqual([TEST_ORG_HANDLE]);

      const allowed = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(workflowName, {
          agent: { prompt: 'Map the data.', skills: [{ namespace: OUTSIDER_NAMESPACE, id: skillName }] },
        }),
      });
      expect(allowed.status(), await allowed.text()).toBe(201);

      const revoke = await request.delete(`/api/skills/${skillName}/shares/${TEST_ORG_HANDLE}?namespace=${OUTSIDER_NAMESPACE}`, { headers: outsider });
      expect(revoke.status(), await revoke.text()).toBe(200);

      const refusedAgain = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(`${workflowName}-2`, {
          agent: { prompt: 'Map the data.', skills: [{ namespace: OUTSIDER_NAMESPACE, id: skillName }] },
        }),
      });
      expect(refusedAgain.status()).toBe(400);
      expect(await refusedAgain.text()).toContain(`skill '${OUTSIDER_NAMESPACE}/${skillName}' does not exist`);
    } finally {
      await request.delete(`/api/workflow-definitions/${workflowName}?namespace=${TEST_ORG_HANDLE}`, { headers: member });
      await request.delete(`/api/skills/${skillName}?namespace=${OUTSIDER_NAMESPACE}`, { headers: outsider });
    }
  });

  test('sharing a private Agent makes it reachable for another workspace\'s workflow', async ({ request }) => {
    const member = sessionCookieHeaders(callers.member);
    const outsider = sessionCookieHeaders(callers.outsider);
    const stamp = Date.now();
    const workflowName = `e2e-share-agent-wd-${stamp}`;

    const createAgent = await request.post('/api/agents', {
      headers: outsider,
      data: {
        name: `L3 Share Agent ${stamp}`,
        iconName: 'Bot',
        description: '',
        foundationModel: 'anthropic/claude-sonnet-4',
        systemPrompt: '',
        inputDescription: '',
        outputDescription: '',
        namespace: OUTSIDER_NAMESPACE,
      },
    });
    expect(createAgent.status(), await createAgent.text()).toBe(201);
    const agentId = ((await createAgent.json()) as { agent: { id: string } }).agent.id;

    try {
      const refused = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(workflowName, { agentId, agent: { prompt: 'Map the data.' } }),
      });
      expect(refused.status()).toBe(400);
      expect(await refused.text()).toContain(`agent '${agentId}' does not exist`);

      const grant = await request.post(`/api/agents/${agentId}/shares`, {
        headers: outsider,
        data: { targetNamespace: TEST_ORG_HANDLE },
      });
      expect(grant.status(), await grant.text()).toBe(200);

      const allowed = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(workflowName, { agentId, agent: { prompt: 'Map the data.' } }),
      });
      expect(allowed.status(), await allowed.text()).toBe(201);

      const revoke = await request.delete(`/api/agents/${agentId}/shares/${TEST_ORG_HANDLE}`, { headers: outsider });
      expect(revoke.status(), await revoke.text()).toBe(200);

      const refusedAgain = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: member,
        data: agentStepWorkflow(`${workflowName}-2`, { agentId, agent: { prompt: 'Map the data.' } }),
      });
      expect(refusedAgain.status()).toBe(400);
      expect(await refusedAgain.text()).toContain(`agent '${agentId}' does not exist`);
    } finally {
      await request.delete(`/api/workflow-definitions/${workflowName}?namespace=${TEST_ORG_HANDLE}`, { headers: member });
      await request.delete(`/api/agents/${agentId}`, { headers: outsider });
    }
  });

  test('a shared Skill reaches the workspace it was shared with on copy and transfer, and not before', async ({ request }) => {
    const api = apiKeyHeaders();
    const stamp = Date.now();
    const skillName = `e2e-share-copy-skill-${stamp}`;
    const copyName = `e2e-share-copy-wd-${stamp}`;
    const transferName = `e2e-share-transfer-wd-${stamp}`;

    // Owned by TEST_ORG_HANDLE itself, so registering the source workflows there
    // always succeeds regardless of sharing — only the copy/transfer target's
    // reachability is what this proves.
    const createSkill = await request.post(`/api/skills?namespace=${TEST_ORG_HANDLE}`, {
      headers: api,
      data: { files: [{ path: 'SKILL.md', contents: `---\nname: ${skillName}\ndescription: Derive ADaM ADSL\n---\n` }] },
    });
    expect(createSkill.status(), await createSkill.text()).toBe(201);

    const skillRef = { agent: { prompt: 'Map the data.', skills: [{ namespace: TEST_ORG_HANDLE, id: skillName }] } };
    for (const name of [copyName, transferName]) {
      const register = await request.post(`/api/workflow-definitions?namespace=${TEST_ORG_HANDLE}`, {
        headers: api,
        data: agentStepWorkflow(name, skillRef),
      });
      expect(register.status(), await register.text()).toBe(201);
    }

    try {
      const copyRefused = await request.post(
        `/api/workflow-definitions/${copyName}/copy?namespace=${TEST_ORG_HANDLE}&targetNamespace=${OUTSIDER_NAMESPACE}`,
        { headers: api, data: {} },
      );
      expect(copyRefused.status()).toBe(400);
      expect(await copyRefused.text()).toContain(`skill '${TEST_ORG_HANDLE}/${skillName}' is private to workspace '${TEST_ORG_HANDLE}'`);

      const transferRefused = await request.post(`/api/workflow-definitions/${transferName}/transfer`, {
        headers: api,
        data: { sourceNamespace: TEST_ORG_HANDLE, targetNamespace: OUTSIDER_NAMESPACE },
      });
      expect(transferRefused.status()).toBe(400);
      expect(await transferRefused.text()).toContain(`skill '${TEST_ORG_HANDLE}/${skillName}' is private to workspace '${TEST_ORG_HANDLE}'`);

      const grant = await request.post(`/api/skills/${skillName}/shares?namespace=${TEST_ORG_HANDLE}`, {
        headers: api,
        data: { targetNamespace: OUTSIDER_NAMESPACE },
      });
      expect(grant.status(), await grant.text()).toBe(200);

      const copyAllowed = await request.post(
        `/api/workflow-definitions/${copyName}/copy?namespace=${TEST_ORG_HANDLE}&targetNamespace=${OUTSIDER_NAMESPACE}`,
        { headers: api, data: {} },
      );
      expect(copyAllowed.status(), await copyAllowed.text()).toBe(201);

      const transferAllowed = await request.post(`/api/workflow-definitions/${transferName}/transfer`, {
        headers: api,
        data: { sourceNamespace: TEST_ORG_HANDLE, targetNamespace: OUTSIDER_NAMESPACE },
      });
      expect(transferAllowed.status(), await transferAllowed.text()).toBe(200);
    } finally {
      const noRuns = { data: { expectedRunCount: 0 } };
      await request.delete(`/api/workflow-definitions/${copyName}?namespace=${TEST_ORG_HANDLE}`, { headers: api, ...noRuns });
      await request.delete(`/api/workflow-definitions/${copyName}?namespace=${OUTSIDER_NAMESPACE}`, { headers: api, ...noRuns });
      await request.delete(`/api/workflow-definitions/${transferName}?namespace=${TEST_ORG_HANDLE}`, { headers: api, ...noRuns });
      await request.delete(`/api/workflow-definitions/${transferName}?namespace=${OUTSIDER_NAMESPACE}`, { headers: api, ...noRuns });
      await request.delete(`/api/skills/${skillName}?namespace=${TEST_ORG_HANDLE}`, { headers: api });
    }
  });
});

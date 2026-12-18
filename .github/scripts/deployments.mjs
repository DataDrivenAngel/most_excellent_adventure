import { previewId } from "./pages.mjs";

export async function report(github, repo, site, previews) {
  const api = github.rest.repos;
  const pulls = await github.paginate(github.rest.pulls.list, {
    ...repo,
    state: "open",
    per_page: 100,
  });
  for (const { number, head } of pulls) {
    if (head.repo?.full_name !== `${repo.owner}/${repo.repo}`) continue;
    const id = previewId(head.ref);
    if (previews[id] !== head.sha) continue;
    const environment = `Skylark PR ${number}`;
    const url = `${site.replace(/\/$/, "")}/branches/${id}/`;
    const {
      data: [latest],
    } = await api.listDeployments({ ...repo, environment, per_page: 1 });
    let deployment = latest;
    if (latest?.sha === head.sha) {
      const {
        data: [status],
      } = await api.listDeploymentStatuses({ ...repo, deployment_id: latest.id, per_page: 1 });
      if (status?.state === "success" && status.environment_url === url) continue;
    } else {
      // Record the exact artifact already published. Never merge the base into the PR.
      const result = await api.createDeployment({
        ...repo,
        ref: head.sha,
        environment,
        auto_merge: false,
        required_contexts: [],
        transient_environment: true,
        production_environment: false,
        description: `Play Skylark PR #${number}`,
      });
      deployment = result.data;
    }
    await api.createDeploymentStatus({
      ...repo,
      deployment_id: deployment.id,
      state: "success",
      environment_url: url,
      description: "Play this branch in your browser",
      auto_inactive: true,
    });
  }
}

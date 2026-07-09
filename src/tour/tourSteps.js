// Ordered steps for the interactive menu walkthrough. Each `target` matches a
// `data-tour="<target>"` attribute on a sidebar nav item. Steps whose target
// isn't in the DOM (the user's role can't see that menu item) are skipped
// automatically, so the tour never points at something they can't access.
// A step with `target: null` renders centered (used for the closing step).
export const TOUR_STEPS = [
  { target: "dashboard", title: "Dashboard", body: "Your home base — an at-a-glance overview of projects, recent scans and findings across your workspace." },
  { target: "projects", title: "Projects", body: "Group related repositories into projects. Most things in RepoGuard are organized under a project." },
  { target: "repositories", title: "Repositories", body: "Connect the repos RepoGuard scans. Add a repo URL, set visibility, and store an access token for private repositories." },
  { target: "schedules", title: "Schedules", body: "Automate recurring scans — daily, weekly, or a custom cron expression, in your timezone." },
  { target: "scans", title: "Scans", body: "Run security scans on demand and watch live progress, then drill into the results." },
  { target: "bugs", title: "Bugs & findings", body: "Triage what scans surface. Resolve or ignore findings to suppress them from future scans." },
  { target: "support", title: "Support Tickets", body: "Raise and track support requests for your organization, with a full conversation thread." },
  { target: null, title: "You're ready to go 🎉", body: "That's the tour. You can replay it anytime from the account menu in the top bar." },
];

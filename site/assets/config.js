/**
 * TWENO Public Download Site & GitHub Releases Configuration
 * Update `owner` and `repo` after pushing to GitHub.
 */
window.TWENO_CONFIG = {
  owner: "narotechindia-code",
  repo: "Tweno",
  version: "1.1.0",
  tag: "v1.1.0",
  license: "ISC",
  branch: "main",
  get repoUrl() {
    return `https://github.com/${this.owner}/${this.repo}`;
  },
  get releasesPageUrl() {
    return `https://github.com/${this.owner}/${this.repo}/releases`;
  },
  get releasesApiUrl() {
    return `https://api.github.com/repos/${this.owner}/${this.repo}/releases`;
  },
  get isConfigured() {
    return (
      Boolean(this.owner) &&
      Boolean(this.repo) &&
      !this.owner.includes("YOUR_GITHUB_USERNAME")
    );
  }
};

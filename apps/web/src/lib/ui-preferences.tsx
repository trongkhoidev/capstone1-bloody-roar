"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type UiTheme = "light" | "dark";

const messages = {
  en: {
    sourceTitle: "Source code for testing",
    sourceEmpty: "Add source code to run tests on submissions.",
    sourceChoose: "Source",
    sourceGitHub: "GitHub",
    sourceZip: "Archive / files",
    sourceZipFile: "Source archive or files",
    sourceVersion: "Version",
    sourceDefault: "Default repository branch",
    sourceCustom: "Another branch or tag",
    sourceRefName: "Branch or tag name",
    sourceRepo: "Repository URL",
    sourceRepoInvalid: "Enter a full repository URL, such as https://github.com/owner/repo (without .git).",
    sourceTree: "Enter the repository URL, then enter the branch or tag separately. Keep the full branch name, including any slashes.",
    sourceRefInvalid: "Enter a valid branch or tag name, up to 200 characters. Wildcards are unsupported.",
    sourcePrepareGit: "Prepare from GitHub",
    sourcePrepareZip: "Prepare uploaded source",
    sourceZipFirst: "Choose ZIP, RAR, 7Z, TAR, TAR.GZ or up to 20 source files (50 MiB total)",
    sourceReplace: "Replace source",
    sourceConfirm: "Confirm replacement",
    sourceCancel: "Cancel",
    sourceImpact: "Replacing this source resets {tests} approved tests, removes the code of {drafts} draft tests and cancels {runs} active runs.",
    sourcePending: "Waiting for a worker",
    sourceProcessing: "Checking source",
    sourceReady: "Source ready",
    sourceFailed: "Source preparation failed",
    sourceLong: "Source preparation is taking longer than usual.",
    sourceSent: "Requested",
    sourceUpdated: "Last updated",
    sourceFullSha: "Full commit SHA",
    sourceDownload: "Download source snapshot",
    sourceReadError: "Could not refresh source status.",
    sourceCheck: "Check status",
    sourceRetry: "Retry preparation",
    sourceSaveError: "Could not save source.",
    sourceBadRepo: "The public repository could not be accessed. Check its URL and visibility.",
    sourceMissingRef: "Branch or tag not found. Check the name and try again.",
    sourceAmbiguous: "A branch and tag share this name. Enter refs/heads/name for the branch or refs/tags/name for the tag.",
    sourceChecksum: "The source checksum did not match. Choose the files again.",
    sourceInvalidZip: "This archive has an unsupported structure. Choose inspectable source files.",
    sourceLimit: "The source exceeds the expanded limits. Reduce content to 200 MiB total, 50 MiB per file and 20,000 entries; recompressing will not fix this.",
    sourceFramework: "Automated tests need a supported Vitest or Python manifest. Source upload and security checks do not require one.",
    sourceTemporary: "Source preparation was interrupted.",
    sourceUnknownRepo: "Check the repository and version before preparing it again.",
    sourceUnknownZip: "Choose new source files to prepare the source again.",
    sourceSupport: "Support reference",
    draftTextCriteria: "Draft criteria from description",
    regenerateTextCriteria: "Regenerate text criteria",
    textOnlyExplanation: "Without a ready source, AI drafts text criteria. Add a GitHub repository, archive or source files above. Automated tests need a supported manifest.",
    incompleteStability: "Stability check incomplete. Verify this case again before approving it.",
    verifyAgain: "Verify again",
    marketplace: "Bounties",
    dashboard: "My work",
    createBounty: "Post bounty",
    admin: "Operations",
    searchTasks: "Search bounties...",
    connectWallet: "Connect wallet",
    profile: "Profile",
    reputation: "Reputation",
    reviewScore: "Review score",
    profileScore: "Profile score",
    credentials: "Credentials",
    credentialCertificate: "Certificate",
    credentialCertification: "Professional certification",
    credentialExperience: "Work experience",
    credentialAward: "Award",
    credentialSelfReported: "Self-reported",
    credentialVerified: "Verified",
    credentialRejected: "Rejected",
    credentialRevoked: "Revoked",
    credentialType: "Type",
    credentialTitle: "Title",
    credentialIssuer: "Issuer or employer",
    credentialEvidence: "Evidence link",
    credentialPrivateEvidence: "Verification URL (optional)",
    credentialEdit: "Edit",
    credentialDelete: "Delete",
    credentialSave: "Save credential",
    credentialAdd: "Add credential",
    credentialCancel: "Cancel",
    credentialSaved: "Credential saved.",
    credentialDeleted: "Credential deleted.",
    credentialSaveError: "Could not save the credential.",
    credentialDeleteError: "Could not delete the credential.",
    credentialPending: "Pending review",
    credentialViewFile: "View file",
    credentialRejectReason: "Reason",
    credentialVerify: "Verify",
    credentialReject: "Reject",
    credentialRejectReasonLabel: "Reason to reject",
    credentialReviewQueue: "Credential review",
    credentialReviewQueueDescription: "Certificates waiting for review, oldest first. Check the file against the title and issuer before verifying.",
    credentialReviewError: "Could not review the credential.",
    noPendingCredentials: "No certificates are waiting for review.",
    completedTasks: "Completed bounties",
    disputesLost: "Disputes lost",
    disconnect: "Disconnect wallet",
    theme: "Theme",
    preferences: "Preferences",
    light: "Light",
    dark: "Dark",
    lightTheme: "Use light theme",
    darkTheme: "Use dark theme",
    marketplaceTitle: "Bounties",
    marketplaceDescription: "Engineering work with the reward held in escrow. Apply with your wallet.",
    openBounties: "Open bounties",
    openBountyPool: "Rewards in open bounties",
    activeDevelopers: "Active developers",
    opportunities: "bounties to apply for",
    networkNotice: "Escrow contract not connected yet",
    comments: "Discussion",
    noComments: "No questions yet. Ask the first one.",
    noIssuesYet: "No bounties yet.",
    commentPlaceholder: "Ask about scope, criteria or timing...",
    addComment: "Post comment",
    signInToComment: "Connect a wallet to join the discussion",
    adminCannotCreateIssue: "Admin accounts cannot post tasks.",
    openProfileSettings: "Open profile settings",
    describeWork: "Describe the work",
    clearAcceptance: "Write the acceptance criteria and pick a reward token. The bounty goes live on the marketplace as soon as you publish.",
    titleLabel: "Title",
    titleHint: "10–120 characters. Say what gets built or fixed.",
    descriptionLabel: "Scope and acceptance criteria",
    categoryLabel: "Category",
    difficultyLabel: "Difficulty",
    notSpecified: "Not set",
    skillsLabel: "Required skills",
    skillsPlaceholder: "Add skills, separated by commas",
    bountyAmount: "Reward amount",
    allowedRange: "Allowed range",
    rewardToken: "Reward token",
    tokenWhitelist: "Only tokens on the platform whitelist are accepted.",
    estimatedDuration: "Estimated duration",
    applicationDeadline: "Application deadline",
    githubRepository: "GitHub repository (optional)",
    cancel: "Cancel",
    publishBounty: "Publish bounty",
    profileHeading: "Your profile",
    profileIntro: "Clients and developers see this before they work with you.",
    displayName: "Display name",
    aboutYou: "About you",
    skillsComma: "Skills (comma separated)",
    accountRole: "Account role",
    developerRole: "Developer · apply and deliver",
    clientRole: "Client · post bounties and hire",
    switchRoles: "You can switch later. Assigned bounties and chat rooms stay on your account.",
    saveProfile: "Save profile",
    trustSignals: "Trust signals",
    github: "GitHub",
    verifiableCredentials: "Verifiable credentials",
    operations: "Operations",
    manageAccounts: "Suspend or restore accounts and log ruling proposals.",
    activeUsers: "Active users",
    openTasks: "Open bounties",
    inProgress: "In progress",
    openDisputes: "Open disputes",
    paidBounties: "Rewards paid out",
    accounts: "Accounts",
    matchingAccounts: "matching accounts",
    suspend: "Suspend",
    restore: "Restore",
    disputes: "Disputes",
    reviewDisputes: "Review evidence and record a proposal before the challenge window closes.",
    noAccounts: "No accounts found.",
    noDisputes: "No open disputes.",
    fileReports: "File reports",
    fileReportsDescription: "Chat files members reported, newest first.",
    noFileReports: "No file reports.",
    reportTask: "Task",
    reportFile: "File",
    reportMember: "Member",
    bytes: "bytes",
    loadMore: "Load more",
    signInTitle: "Sign in to Bloody-Roar",
    signInWalletDesc: "Connect a wallet and sign the SIWE message.",
    web3Wallets: "Web3 wallets",
    linkedAccounts: "Linked accounts",
    socialLoginUnavailable: "Social sign-in is not available yet. Sign in with an EVM wallet, then link GitHub in your profile to verify your account.",
    connectBeforePosting: "Connect a wallet before posting",
    walletSessionPurpose: "Your signed wallet session proves you own the bounty. It also covers applicants, deliveries and escrow actions.",
    descriptionHint: "Markdown is supported",
    titlePlaceholder: "e.g. Fix wallet connection on mobile Safari",
    descriptionPlaceholder: "What needs doing, and how will you know it is done? Add context and links.",
    difficultyEasy: "Easy",
    difficultyMedium: "Medium",
    difficultyHard: "Hard",
    difficultyExpert: "Expert",
    skillExample: "e.g. 2–3 days",
    deadlineHint: "Choose a future date",
    avatarUrl: "Avatar URL",
    locationLabel: "Location",
    namePlaceholder: "Your name",
    locationPlaceholder: "City, country or remote",
    bioPlaceholder: "What you build and what you have shipped.",
    verifiedAs: "Verified as",
    linkGithub: "Link GitHub account",
    linkGithubDescription: "Link GitHub to prove which account does your project work.",
    profileDetailsStored: "Bloody-Roar stores these details and shows them to people on your bounties.",
    wallet: "Wallet",
    noExternalCredentials: "No external credentials yet. EAS attestations will appear once that integration is on.",
    platformReputationExplanation: "Reputation combines the average platform rating with points from credentials verified by the platform. EAS attestations are separate signed credentials.",
  },
} as const;

type MessageKey = keyof typeof messages.en;

interface UiPreferences {
  theme: UiTheme;
  setTheme: (theme: UiTheme) => void;
  t: (key: MessageKey) => string;
}

const defaultPreferences: UiPreferences = {
  theme: "light",
  setTheme: () => undefined,
  t: (key) => messages.en[key],
};

const UiPreferencesContext = createContext<UiPreferences>(defaultPreferences);

function applyTheme(theme: UiTheme) {
  const root = document.documentElement;
  root.lang = "en";
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.classList.toggle("light", theme === "light");
  root.style.colorScheme = theme;
  if (typeof document !== "undefined" && document.body) {
    document.body.dataset.theme = theme;
    document.body.classList.toggle("dark", theme === "dark");
    document.body.classList.toggle("light", theme === "light");
  }
}

export function UiPreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<UiTheme>("light");

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("bloody-roar-theme");
    const systemPrefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
    const nextTheme: UiTheme = savedTheme === "dark" || savedTheme === "light" ? savedTheme : systemPrefersDark ? "dark" : "light";
    setThemeState(nextTheme);
    applyTheme(nextTheme);
  }, []);

  const setTheme = useCallback((next: UiTheme) => {
    setThemeState(next);
    window.localStorage.setItem("bloody-roar-theme", next);
    applyTheme(next);
  }, []);

  const value = useMemo<UiPreferences>(() => ({ theme, setTheme, t: (key) => messages.en[key] }), [theme, setTheme]);

  return <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>;
}

export function useUiPreferences() {
  return useContext(UiPreferencesContext);
}

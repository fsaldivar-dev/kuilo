import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

// In-memory stand-in for the Electron main process: one tree per vault folder
// and a "current" vault, which chooseOrCreateFolder switches (like main.cjs).
const VAULT_A = "/Users/me/proyecto-a";
const VAULT_B = "/Users/me/proyecto-b";
const store = { current: VAULT_A, trees: {} };

const page = (packageName, title) => ({
  id: `${packageName}/${title}`,
  title,
  packageName,
  pagePath: `${title.toLowerCase().replace(/\s+/g, "-")}/page.json`,
  sourceType: "page-json",
  children: [],
});

window.notesApi = {
  getVault: vi.fn(async () => ({ vaultPath: store.current, isDefault: false })),
  listTree: vi.fn(async () => structuredClone(store.trees[store.current] || [])),
  readDoc: vi.fn(async ({ packageName, pagePath }) => {
    const pkg = (store.trees[store.current] || []).find((p) => p.name === packageName);
    const found = pkg?.pages.find((p) => p.pagePath === pagePath);
    if (!found) throw new Error(`ENOENT: ${store.current}/${packageName}/${pagePath}`);
    return { title: found.title, sourceType: "page-json", document: { meta: { title: found.title }, blocks: [] } };
  }),
  listDocVersions: vi.fn(async () => []),
  createPackage: vi.fn(async ({ name }) => {
    const tree = (store.trees[store.current] ||= []);
    if (!tree.some((p) => p.name === name)) tree.push({ id: name, name, pages: [] });
    return { id: name, name, pages: [] };
  }),
  createDoc: vi.fn(async ({ packageName, title }) => {
    const pkg = store.trees[store.current].find((p) => p.name === packageName);
    const created = page(packageName, title);
    pkg.pages.push(created);
    return { ...created, document: { meta: { title }, blocks: [] } };
  }),
  saveDoc: vi.fn(async ({ packageName, pagePath }) => ({ packageName, pagePath })),
  saveWorkflow: vi.fn(async () => ({ ok: true })),
  chooseOrCreateFolder: vi.fn(async () => {
    store.current = VAULT_B;
    return { path: VAULT_B };
  }),
};

// The real wizard is a multi-step form; this stand-in picks the folder (which
// switches the vault in main) and completes, as the last wizard step does.
vi.mock("@/components/project-wizard/ProjectWizard", () => ({
  ProjectWizard: ({ onComplete }) => (
    <button
      type="button"
      onClick={async () => {
        const { path } = await window.notesApi.chooseOrCreateFolder();
        await onComplete({ projectName: "Proyecto B", projectDesc: "", vaultPath: path, areas: [] });
      }}
    >
      finish-wizard
    </button>
  ),
}));

// The editor workspace is not under test; show only which document is open.
vi.mock("@/components/workspace/Workspace", () => ({
  Workspace: ({ vault }) => <div data-testid="active-doc">{vault.activeDoc?.title || ""}</div>,
}));

const { default: App } = await import("@/App.jsx");

describe("Nuevo proyecto (wizard) switches the UI to the new vault", () => {
  beforeEach(() => {
    store.current = VAULT_A;
    store.trees = {
      [VAULT_A]: [{ id: "notas", name: "notas", pages: [page("notas", "Idea A")] }],
      [VAULT_B]: [],
    };
    vi.clearAllMocks();
  });

  it("shows the new vault name and opens the new project's start page", async () => {
    const { container } = render(<App />);
    const vaultBtn = () => container.querySelector(".vault-btn");

    await waitFor(() => expect(vaultBtn().textContent).toBe("proyecto-a"));
    await waitFor(() => expect(screen.getByTestId("active-doc").textContent).toBe("Idea A"));

    fireEvent.click(screen.getByText("Nuevo proyecto"));
    await act(async () => {
      fireEvent.click(screen.getByText("finish-wizard"));
    });

    // Footer vault button must name the vault the project was created in.
    await waitFor(() => expect(vaultBtn().textContent).toBe("proyecto-b"));
    expect(vaultBtn().getAttribute("title")).toBe(VAULT_B);

    // The open document must come from the new project, not the previous one.
    await waitFor(() => expect(screen.getByTestId("active-doc").textContent).toBe("Empieza aquí"));
    const sidebarPackages = [...container.querySelectorAll(".pkg-toggle span")].map((el) => el.textContent);
    expect(sidebarPackages).toEqual(["_inicio"]);
  });
});

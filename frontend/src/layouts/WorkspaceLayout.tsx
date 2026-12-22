import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { ChevronsLeft, ChevronsRight, LayoutDashboard, GitBranch, History, LogOut, Menu, X } from "lucide-react";
import { useAuth } from "../features/auth/auth.context.ts";
import BackendStatus from "../components/BackendStatus";
import Brand from "../components/Brand";

const navigation = [
    { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    { label: "Workflows", path: "/workflows", icon: GitBranch },
    { label: "Executions", path: "/executions", icon: History }
];

export default function WorkspaceLayout() {
    const confirmLogout = useRef<(() => void) | null>(null);
    const { user, logout } = useAuth();
    const editor = useLocation().pathname.endsWith("/editor");
    const [rail, setRail] = useState(false);
    const [expandedEditor, expandEditor] = useState(false);
    const compact = editor ? !expandedEditor : rail;
    const setCompact = (value: boolean) => editor ? expandEditor(!value) : setRail(value);
    const [mobileView, setMobileView] = useState(() => window.matchMedia?.("(max-width: 768px)").matches ?? false);
    const drawer = useRef<HTMLDialogElement>(null);
    const location = useLocation();
    useEffect(() => {
        const close = () => drawer.current?.close();
        if (drawer.current?.open) close();
        const desktop = window.matchMedia?.("(min-width: 769px)");
        const resize = () => { close(); setMobileView(!desktop?.matches); };
        desktop?.addEventListener("change", resize);
        return () => desktop?.removeEventListener("change", resize);
    }, [location]);

    function sidebar(mobile: boolean) {
        const collapsed = !mobile && compact;
        const Toggle = mobile ? X : collapsed ? ChevronsRight : ChevronsLeft;
        return <aside className="workspace-sidebar">
            <div className="brand-row">
                <Link to="/dashboard" aria-label="FlowForge"><Brand /></Link>
                <button className="icon-action" aria-label={mobile ? "Close navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    onClick={() => mobile ? drawer.current?.close() : setCompact(!compact)}><Toggle size={18} /></button>
            </div>
            <small>WORKSPACE</small>
            <nav className="workspace-navigation" aria-label="Main navigation">
                {navigation.map(({ label, path, icon: Icon }) =>
                    <NavLink key={path} to={path} aria-label={label} data-tip={collapsed ? label : undefined}
                        onClick={() => { if (drawer.current?.open) drawer.current.close(); }}
                        className={({isActive}) => "workspace-nav-link" + (isActive ? " active" : "")}>
                        <Icon size={23} strokeWidth={1.65} /><span>{label}</span>
                    </NavLink>)}
            </nav>
            {mobile === mobileView && <BackendStatus />}
            {user && <div className="workspace-account">
                <span className="workspace-avatar" title={user.email} aria-hidden="true">
                    {Array.from(user.name.trim())[0]?.toUpperCase() ?? "?"}
                </span>
                <div className="workspace-account-details">
                    <strong title={user.name}>{user.name}</strong><span title={user.email}>{user.email}</span>
                </div>
                <button type="button" className="workspace-logout" onClick={() => {
                    if (drawer.current?.open) drawer.current.close();
                    (confirmLogout.current ?? logout)();
                }} aria-label="Sign out" title="Sign out"><LogOut size={21} /></button>
            </div>}
        </aside>;
    }

    return <div className={"workspace-layout" + (compact ? " compact" : "")}>
        <a href="#workspace-content" className="skip-link">Skip to main content</a>
        {sidebar(false)}
        <div className="mobile-bar">
            <button className="icon-action" aria-label="Open navigation" aria-haspopup="dialog"
                onClick={() => drawer.current?.showModal()}><Menu /></button>
            <Brand />
        </div>
        <dialog ref={drawer} aria-label="Workspace navigation" className="drawer">{sidebar(true)}</dialog>
        <main id="workspace-content" className="workspace-content" tabIndex={-1}>
            <Outlet context={confirmLogout} />
        </main>
    </div>;
}

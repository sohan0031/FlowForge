import { Outlet, useLocation } from "react-router";
import Brand from "../components/Brand";
import { Illustration } from "../components/FlowArt";

export default function AuthLayout() {
    const { pathname } = useLocation();
    return <main className="welcome">
        <section className="intro">
            <Brand />
            <p>Build workflows. <span>Automate the rest.</span></p>
            <Illustration />
        </section>
        <div key={pathname} className="glass-panel"><Outlet /></div>
    </main>;
}


import app from "./app.js";
import { env } from "./config/env.js";

const HOST = "127.0.0.1";

app.listen(env.PORT, HOST, (error?: Error) => {

    if (error) {
        console.error("Failed to start FlowForge:", error.message);
        process.exitCode = 1;
        return;
    }

    console.log("=================================");
    console.log("FlowForge Backend Started");
    console.log(`Environment: ${env.NODE_ENV}`);
    console.log(`Server: http://${HOST}:${env.PORT}`);
    console.log(`Health: http://${HOST}:${env.PORT}/api/health`);
    console.log("=================================");

});

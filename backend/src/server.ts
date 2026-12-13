
import app from "./app.js";

const PORT: number = 5000;
const HOST: string = "127.0.0.1";

app.listen(PORT, HOST, () => {

    console.log("=================================");
    console.log("FlowForge Backend Started");
    console.log(`Server: http://${HOST}:${PORT}`);
    console.log(`Health: http://${HOST}:${PORT}/api/health`);
    console.log("=================================");

});

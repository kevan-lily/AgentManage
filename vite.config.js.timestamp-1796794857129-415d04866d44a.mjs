// vite.config.js
import { defineConfig } from "file:///Users/lizhengkai/Desktop/WorkStation/AgentManangeUI/node_modules/vite/dist/node/index.js";
import vue from "file:///Users/lizhengkai/Desktop/WorkStation/AgentManangeUI/node_modules/@vitejs/plugin-vue/dist/index.mjs";

// vite-git-plugin.js
import { exec } from "child_process";
import { promisify } from "util";
var execAsync = promisify(exec);
function viteGitPlugin() {
  return {
    name: "vite-plugin-git",
    configureServer(server) {
      server.middlewares.use("/api/git/info", async (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          res.end("Method not allowed");
          return;
        }
        try {
          const url = new URL(req.url, "http://localhost");
          const projectPath = url.searchParams.get("path");
          if (!projectPath) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Project path is required" }));
            return;
          }
          if (!projectPath.startsWith("/")) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Path must be absolute" }));
            return;
          }
          try {
            await execAsync(`test -d "${projectPath}"`);
          } catch {
            res.statusCode = 404;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Directory not found" }));
            return;
          }
          const { stdout: branch } = await execAsync(
            `cd "${projectPath}" && git rev-parse --abbrev-ref HEAD`,
            { encoding: "utf8", env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } }
          );
          const { stdout: lastCommit } = await execAsync(
            `cd "${projectPath}" && git log -1 --pretty=format:"%h - %s (%cr)"`,
            { encoding: "utf8", env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } }
          );
          const { stdout: status } = await execAsync(
            `cd "${projectPath}" && git status --short`,
            { encoding: "utf8", env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } }
          );
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({
            branch: branch.trim(),
            lastCommit: lastCommit.trim(),
            status: status.trim()
          }));
        } catch (error) {
          console.error("Git API error:", error);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({
            error: error.message,
            branch: "",
            lastCommit: "",
            status: ""
          }));
        }
      });
      server.middlewares.use("/api/git/commits", async (req, res) => {
        if (req.method !== "GET") {
          res.statusCode = 405;
          res.end("Method not allowed");
          return;
        }
        try {
          const url = new URL(req.url, "http://localhost");
          const projectPath = url.searchParams.get("path");
          const limit = url.searchParams.get("limit") || "20";
          if (!projectPath) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Project path is required" }));
            return;
          }
          if (!projectPath.startsWith("/")) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Path must be absolute" }));
            return;
          }
          try {
            await execAsync(`test -d "${projectPath}"`);
          } catch {
            res.statusCode = 404;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Directory not found" }));
            return;
          }
          const { stdout } = await execAsync(
            `cd "${projectPath}" && git log --pretty=format:"%H|%h|%s|%an|%ad" -${limit}`,
            { encoding: "utf8", env: { ...process.env, LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" } }
          );
          const commits = stdout.split("\n").filter(Boolean).map((line) => {
            const [hash, shortHash, message, author, date] = line.split("|");
            return { hash, shortHash, message, author, date };
          });
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(commits));
        } catch (error) {
          console.error("Git commits API error:", error);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: error.message }));
        }
      });
    }
  };
}

// vite.config.js
var vite_config_default = defineConfig({
  plugins: [
    vue(),
    viteGitPlugin()
  ],
  server: {
    host: "0.0.0.0",
    port: 5173
  },
  resolve: {
    alias: {
      "@": "/src"
    }
  }
});
export {
  vite_config_default as default
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsidml0ZS5jb25maWcuanMiLCAidml0ZS1naXQtcGx1Z2luLmpzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiL1VzZXJzL2xpemhlbmdrYWkvRGVza3RvcC9Xb3JrU3RhdGlvbi9BZ2VudE1hbmFuZ2VVSVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiL1VzZXJzL2xpemhlbmdrYWkvRGVza3RvcC9Xb3JrU3RhdGlvbi9BZ2VudE1hbmFuZ2VVSS92aXRlLmNvbmZpZy5qc1wiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9pbXBvcnRfbWV0YV91cmwgPSBcImZpbGU6Ly8vVXNlcnMvbGl6aGVuZ2thaS9EZXNrdG9wL1dvcmtTdGF0aW9uL0FnZW50TWFuYW5nZVVJL3ZpdGUuY29uZmlnLmpzXCI7aW1wb3J0IHsgZGVmaW5lQ29uZmlnIH0gZnJvbSAndml0ZSdcbmltcG9ydCB2dWUgZnJvbSAnQHZpdGVqcy9wbHVnaW4tdnVlJ1xuaW1wb3J0IHZpdGVHaXRQbHVnaW4gZnJvbSAnLi92aXRlLWdpdC1wbHVnaW4uanMnXG5cbmV4cG9ydCBkZWZhdWx0IGRlZmluZUNvbmZpZyh7XG4gIHBsdWdpbnM6IFtcbiAgICB2dWUoKSxcbiAgICB2aXRlR2l0UGx1Z2luKClcbiAgXSxcbiAgc2VydmVyOiB7XG4gICAgaG9zdDogJzAuMC4wLjAnLFxuICAgIHBvcnQ6IDUxNzNcbiAgfSxcbiAgcmVzb2x2ZToge1xuICAgIGFsaWFzOiB7XG4gICAgICAnQCc6ICcvc3JjJ1xuICAgIH1cbiAgfVxufSlcbiIsICJjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfZGlybmFtZSA9IFwiL1VzZXJzL2xpemhlbmdrYWkvRGVza3RvcC9Xb3JrU3RhdGlvbi9BZ2VudE1hbmFuZ2VVSVwiO2NvbnN0IF9fdml0ZV9pbmplY3RlZF9vcmlnaW5hbF9maWxlbmFtZSA9IFwiL1VzZXJzL2xpemhlbmdrYWkvRGVza3RvcC9Xb3JrU3RhdGlvbi9BZ2VudE1hbmFuZ2VVSS92aXRlLWdpdC1wbHVnaW4uanNcIjtjb25zdCBfX3ZpdGVfaW5qZWN0ZWRfb3JpZ2luYWxfaW1wb3J0X21ldGFfdXJsID0gXCJmaWxlOi8vL1VzZXJzL2xpemhlbmdrYWkvRGVza3RvcC9Xb3JrU3RhdGlvbi9BZ2VudE1hbmFuZ2VVSS92aXRlLWdpdC1wbHVnaW4uanNcIjtpbXBvcnQgeyBleGVjIH0gZnJvbSAnY2hpbGRfcHJvY2VzcydcbmltcG9ydCB7IHByb21pc2lmeSB9IGZyb20gJ3V0aWwnXG5cbmNvbnN0IGV4ZWNBc3luYyA9IHByb21pc2lmeShleGVjKVxuXG5leHBvcnQgZGVmYXVsdCBmdW5jdGlvbiB2aXRlR2l0UGx1Z2luKCkge1xuICByZXR1cm4ge1xuICAgIG5hbWU6ICd2aXRlLXBsdWdpbi1naXQnLFxuICAgIGNvbmZpZ3VyZVNlcnZlcihzZXJ2ZXIpIHtcbiAgICAgIC8vIEdpdCBBUEkgXHU3QUVGXHU3MEI5XG4gICAgICBzZXJ2ZXIubWlkZGxld2FyZXMudXNlKCcvYXBpL2dpdC9pbmZvJywgYXN5bmMgKHJlcSwgcmVzKSA9PiB7XG4gICAgICAgIGlmIChyZXEubWV0aG9kICE9PSAnR0VUJykge1xuICAgICAgICAgIHJlcy5zdGF0dXNDb2RlID0gNDA1XG4gICAgICAgICAgcmVzLmVuZCgnTWV0aG9kIG5vdCBhbGxvd2VkJylcbiAgICAgICAgICByZXR1cm5cbiAgICAgICAgfVxuXG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgY29uc3QgdXJsID0gbmV3IFVSTChyZXEudXJsLCAnaHR0cDovL2xvY2FsaG9zdCcpXG4gICAgICAgICAgY29uc3QgcHJvamVjdFBhdGggPSB1cmwuc2VhcmNoUGFyYW1zLmdldCgncGF0aCcpXG4gICAgICAgICAgXG4gICAgICAgICAgaWYgKCFwcm9qZWN0UGF0aCkge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDBcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ1Byb2plY3QgcGF0aCBpcyByZXF1aXJlZCcgfSkpXG4gICAgICAgICAgICByZXR1cm5cbiAgICAgICAgICB9XG5cbiAgICAgICAgICAvLyBcdTY4QzBcdTY3RTVcdThERUZcdTVGODRcdTY2MkZcdTU0MjZcdTVCNThcdTU3MjhcbiAgICAgICAgICBpZiAoIXByb2plY3RQYXRoLnN0YXJ0c1dpdGgoJy8nKSkge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDBcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ1BhdGggbXVzdCBiZSBhYnNvbHV0ZScgfSkpXG4gICAgICAgICAgICByZXR1cm5cbiAgICAgICAgICB9XG4gICAgICAgICAgXG4gICAgICAgICAgLy8gXHU2OEMwXHU2N0U1XHU3NkVFXHU1RjU1XHU2NjJGXHU1NDI2XHU1QjU4XHU1NzI4XG4gICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGF3YWl0IGV4ZWNBc3luYyhgdGVzdCAtZCBcIiR7cHJvamVjdFBhdGh9XCJgKVxuICAgICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDRcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ0RpcmVjdG9yeSBub3QgZm91bmQnIH0pKVxuICAgICAgICAgICAgcmV0dXJuXG4gICAgICAgICAgfVxuICAgICAgICAgIFxuICAgICAgICAgIC8vIFx1ODNCN1x1NTNENlx1NUY1M1x1NTI0RFx1NTIwNlx1NjUyRlxuICAgICAgICAgIGNvbnN0IHsgc3Rkb3V0OiBicmFuY2ggfSA9IGF3YWl0IGV4ZWNBc3luYyhcbiAgICAgICAgICAgIGBjZCBcIiR7cHJvamVjdFBhdGh9XCIgJiYgZ2l0IHJldi1wYXJzZSAtLWFiYnJldi1yZWYgSEVBRGAsXG4gICAgICAgICAgICB7IGVuY29kaW5nOiAndXRmOCcsIGVudjogeyAuLi5wcm9jZXNzLmVudiwgTEFORzogJ2VuX1VTLlVURi04JywgTENfQUxMOiAnZW5fVVMuVVRGLTgnIH0gfVxuICAgICAgICAgIClcbiAgICAgICAgICBcbiAgICAgICAgICAvLyBcdTgzQjdcdTUzRDZcdTY3MDBcdThGRDFcdTRFMDBcdTZCMjFcdTYzRDBcdTRFQTRcbiAgICAgICAgICBjb25zdCB7IHN0ZG91dDogbGFzdENvbW1pdCB9ID0gYXdhaXQgZXhlY0FzeW5jKFxuICAgICAgICAgICAgYGNkIFwiJHtwcm9qZWN0UGF0aH1cIiAmJiBnaXQgbG9nIC0xIC0tcHJldHR5PWZvcm1hdDpcIiVoIC0gJXMgKCVjcilcImAsXG4gICAgICAgICAgICB7IGVuY29kaW5nOiAndXRmOCcsIGVudjogeyAuLi5wcm9jZXNzLmVudiwgTEFORzogJ2VuX1VTLlVURi04JywgTENfQUxMOiAnZW5fVVMuVVRGLTgnIH0gfVxuICAgICAgICAgIClcbiAgICAgICAgICBcbiAgICAgICAgICAvLyBcdTgzQjdcdTUzRDZcdTVERTVcdTRGNUNcdTUzM0FcdTcyQjZcdTYwMDFcbiAgICAgICAgICBjb25zdCB7IHN0ZG91dDogc3RhdHVzIH0gPSBhd2FpdCBleGVjQXN5bmMoXG4gICAgICAgICAgICBgY2QgXCIke3Byb2plY3RQYXRofVwiICYmIGdpdCBzdGF0dXMgLS1zaG9ydGAsXG4gICAgICAgICAgICB7IGVuY29kaW5nOiAndXRmOCcsIGVudjogeyAuLi5wcm9jZXNzLmVudiwgTEFORzogJ2VuX1VTLlVURi04JywgTENfQUxMOiAnZW5fVVMuVVRGLTgnIH0gfVxuICAgICAgICAgIClcblxuICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uOyBjaGFyc2V0PXV0Zi04JylcbiAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHtcbiAgICAgICAgICAgIGJyYW5jaDogYnJhbmNoLnRyaW0oKSxcbiAgICAgICAgICAgIGxhc3RDb21taXQ6IGxhc3RDb21taXQudHJpbSgpLFxuICAgICAgICAgICAgc3RhdHVzOiBzdGF0dXMudHJpbSgpXG4gICAgICAgICAgfSkpXG4gICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XG4gICAgICAgICAgY29uc29sZS5lcnJvcignR2l0IEFQSSBlcnJvcjonLCBlcnJvcilcbiAgICAgICAgICByZXMuc3RhdHVzQ29kZSA9IDUwMFxuICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICByZXMuZW5kKEpTT04uc3RyaW5naWZ5KHsgXG4gICAgICAgICAgICBlcnJvcjogZXJyb3IubWVzc2FnZSxcbiAgICAgICAgICAgIGJyYW5jaDogJycsXG4gICAgICAgICAgICBsYXN0Q29tbWl0OiAnJyxcbiAgICAgICAgICAgIHN0YXR1czogJydcbiAgICAgICAgICB9KSlcbiAgICAgICAgfVxuICAgICAgfSlcblxuICAgICAgLy8gXHU4M0I3XHU1M0Q2XHU2M0QwXHU0RUE0XHU1Mzg2XHU1M0YyXG4gICAgICBzZXJ2ZXIubWlkZGxld2FyZXMudXNlKCcvYXBpL2dpdC9jb21taXRzJywgYXN5bmMgKHJlcSwgcmVzKSA9PiB7XG4gICAgICAgIGlmIChyZXEubWV0aG9kICE9PSAnR0VUJykge1xuICAgICAgICAgIHJlcy5zdGF0dXNDb2RlID0gNDA1XG4gICAgICAgICAgcmVzLmVuZCgnTWV0aG9kIG5vdCBhbGxvd2VkJylcbiAgICAgICAgICByZXR1cm5cbiAgICAgICAgfVxuXG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgY29uc3QgdXJsID0gbmV3IFVSTChyZXEudXJsLCAnaHR0cDovL2xvY2FsaG9zdCcpXG4gICAgICAgICAgY29uc3QgcHJvamVjdFBhdGggPSB1cmwuc2VhcmNoUGFyYW1zLmdldCgncGF0aCcpXG4gICAgICAgICAgY29uc3QgbGltaXQgPSB1cmwuc2VhcmNoUGFyYW1zLmdldCgnbGltaXQnKSB8fCAnMjAnXG4gICAgICAgICAgXG4gICAgICAgICAgaWYgKCFwcm9qZWN0UGF0aCkge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDBcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ1Byb2plY3QgcGF0aCBpcyByZXF1aXJlZCcgfSkpXG4gICAgICAgICAgICByZXR1cm5cbiAgICAgICAgICB9XG5cbiAgICAgICAgICAvLyBcdTY4QzBcdTY3RTVcdThERUZcdTVGODRcbiAgICAgICAgICBpZiAoIXByb2plY3RQYXRoLnN0YXJ0c1dpdGgoJy8nKSkge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDBcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ1BhdGggbXVzdCBiZSBhYnNvbHV0ZScgfSkpXG4gICAgICAgICAgICByZXR1cm5cbiAgICAgICAgICB9XG4gICAgICAgICAgXG4gICAgICAgICAgLy8gXHU2OEMwXHU2N0U1XHU3NkVFXHU1RjU1XHU2NjJGXHU1NDI2XHU1QjU4XHU1NzI4XG4gICAgICAgICAgdHJ5IHtcbiAgICAgICAgICAgIGF3YWl0IGV4ZWNBc3luYyhgdGVzdCAtZCBcIiR7cHJvamVjdFBhdGh9XCJgKVxuICAgICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA0MDRcbiAgICAgICAgICAgIHJlcy5zZXRIZWFkZXIoJ0NvbnRlbnQtVHlwZScsICdhcHBsaWNhdGlvbi9qc29uJylcbiAgICAgICAgICAgIHJlcy5lbmQoSlNPTi5zdHJpbmdpZnkoeyBlcnJvcjogJ0RpcmVjdG9yeSBub3QgZm91bmQnIH0pKVxuICAgICAgICAgICAgcmV0dXJuXG4gICAgICAgICAgfVxuICAgICAgICAgIFxuICAgICAgICAgIGNvbnN0IHsgc3Rkb3V0IH0gPSBhd2FpdCBleGVjQXN5bmMoXG4gICAgICAgICAgICBgY2QgXCIke3Byb2plY3RQYXRofVwiICYmIGdpdCBsb2cgLS1wcmV0dHk9Zm9ybWF0OlwiJUh8JWh8JXN8JWFufCVhZFwiIC0ke2xpbWl0fWAsXG4gICAgICAgICAgICB7IGVuY29kaW5nOiAndXRmOCcsIGVudjogeyAuLi5wcm9jZXNzLmVudiwgTEFORzogJ2VuX1VTLlVURi04JywgTENfQUxMOiAnZW5fVVMuVVRGLTgnIH0gfVxuICAgICAgICAgIClcbiAgICAgICAgICBcbiAgICAgICAgICBjb25zdCBjb21taXRzID0gc3Rkb3V0LnNwbGl0KCdcXG4nKS5maWx0ZXIoQm9vbGVhbikubWFwKGxpbmUgPT4ge1xuICAgICAgICAgICAgY29uc3QgW2hhc2gsIHNob3J0SGFzaCwgbWVzc2FnZSwgYXV0aG9yLCBkYXRlXSA9IGxpbmUuc3BsaXQoJ3wnKVxuICAgICAgICAgICAgcmV0dXJuIHsgaGFzaCwgc2hvcnRIYXNoLCBtZXNzYWdlLCBhdXRob3IsIGRhdGUgfVxuICAgICAgICAgIH0pXG5cbiAgICAgICAgICByZXMuc2V0SGVhZGVyKCdDb250ZW50LVR5cGUnLCAnYXBwbGljYXRpb24vanNvbjsgY2hhcnNldD11dGYtOCcpXG4gICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeShjb21taXRzKSlcbiAgICAgICAgfSBjYXRjaCAoZXJyb3IpIHtcbiAgICAgICAgICBjb25zb2xlLmVycm9yKCdHaXQgY29tbWl0cyBBUEkgZXJyb3I6JywgZXJyb3IpXG4gICAgICAgICAgcmVzLnN0YXR1c0NvZGUgPSA1MDBcbiAgICAgICAgICByZXMuc2V0SGVhZGVyKCdDb250ZW50LVR5cGUnLCAnYXBwbGljYXRpb24vanNvbicpXG4gICAgICAgICAgcmVzLmVuZChKU09OLnN0cmluZ2lmeSh7IGVycm9yOiBlcnJvci5tZXNzYWdlIH0pKVxuICAgICAgICB9XG4gICAgICB9KVxuICAgIH1cbiAgfVxufVxuIl0sCiAgIm1hcHBpbmdzIjogIjtBQUE4VSxTQUFTLG9CQUFvQjtBQUMzVyxPQUFPLFNBQVM7OztBQ0RzVSxTQUFTLFlBQVk7QUFDM1csU0FBUyxpQkFBaUI7QUFFMUIsSUFBTSxZQUFZLFVBQVUsSUFBSTtBQUVqQixTQUFSLGdCQUFpQztBQUN0QyxTQUFPO0FBQUEsSUFDTCxNQUFNO0FBQUEsSUFDTixnQkFBZ0IsUUFBUTtBQUV0QixhQUFPLFlBQVksSUFBSSxpQkFBaUIsT0FBTyxLQUFLLFFBQVE7QUFDMUQsWUFBSSxJQUFJLFdBQVcsT0FBTztBQUN4QixjQUFJLGFBQWE7QUFDakIsY0FBSSxJQUFJLG9CQUFvQjtBQUM1QjtBQUFBLFFBQ0Y7QUFFQSxZQUFJO0FBQ0YsZ0JBQU0sTUFBTSxJQUFJLElBQUksSUFBSSxLQUFLLGtCQUFrQjtBQUMvQyxnQkFBTSxjQUFjLElBQUksYUFBYSxJQUFJLE1BQU07QUFFL0MsY0FBSSxDQUFDLGFBQWE7QUFDaEIsZ0JBQUksYUFBYTtBQUNqQixnQkFBSSxVQUFVLGdCQUFnQixrQkFBa0I7QUFDaEQsZ0JBQUksSUFBSSxLQUFLLFVBQVUsRUFBRSxPQUFPLDJCQUEyQixDQUFDLENBQUM7QUFDN0Q7QUFBQSxVQUNGO0FBR0EsY0FBSSxDQUFDLFlBQVksV0FBVyxHQUFHLEdBQUc7QUFDaEMsZ0JBQUksYUFBYTtBQUNqQixnQkFBSSxVQUFVLGdCQUFnQixrQkFBa0I7QUFDaEQsZ0JBQUksSUFBSSxLQUFLLFVBQVUsRUFBRSxPQUFPLHdCQUF3QixDQUFDLENBQUM7QUFDMUQ7QUFBQSxVQUNGO0FBR0EsY0FBSTtBQUNGLGtCQUFNLFVBQVUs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

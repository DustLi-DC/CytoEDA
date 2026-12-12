# 本机与单机部署

前端可单独运行。用 Node.js 24 执行 `npm ci` 和 `npm run build`。双击 `dist/CytoEDA.html` 或用 `npm run preview` 浏览。单文件无需联网。HTML 引用带内容摘要的静态资源。构建生成 gzip、Brotli 文件及 `dist/release.json`。校验清单依赖可信发布来源，本身没有数字签名。

## 离线回访

HTTPS 或本机可信上下文下，生产版在浏览器空闲时注册 `sw.js`。仅在清单中所有页面资源均通过 SHA-256 核验后才写入新离线缓存。刷新优先请求新 HTML，网络中断时读取已核验页面。新版本激活时清除同一部署路径的旧缓存。普通远程 HTTP 依靠浏览器 HTTP 缓存。单文件不注册服务工作线程。

## 启动只读核验服务

在项目根目录建立 Python 3.13 虚拟环境并激活。先完成前端构建，确保数据库、快照和版本清单一致。

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --workers 1
```

- `GET /api/v1/health` 核对软件版本、数据版本、SQLite 文件及快照摘要。异常返回 503。内存按字节记录，包括进程 RSS、采样峰值与系统交换空间。RSS 求和可能重复计算共享页，采样值不保证捕获瞬时峰值。
- `GET /api/v1/logic/0111` 按 4 位或 8 位目标列查询数字逻辑图、门数、深度及版本摘要。非法位串返回 422。
- 在服务器本机调用 `POST /api/v1/audits` 检查静态文件、预压缩文件、SQLite 完整性和 272 个逻辑函数，并由 Python 独立核验 2,112 个输入行。服务只校验固定发布目录。以返回的 id 调用 `GET /api/v1/audits/{id}` 查询或 `DELETE /api/v1/audits/{id}` 请求取消。收到取消请求后轮询到终态。已结束的任务保留原结果。
- 最多同时处理两项，可另等候四项，超出返回 429。主进程保留最近最多 64 条状态，重启清空。当前没有科学仿真接口。

## Linux 配置模板

`bash deploy/deploy.sh` 在未上线目录检查 Swap、安装依赖、测试、构建和核验，不改动系统配置。服务模板按源码根目录 `/srv/cytoeda`、独立低权限用户及组 `cytoeda` 编写。如有变更，应同步调整路径和服务账号。在目标目录重新建立虚拟环境，不直接移动已安装的虚拟环境。确保服务账号可读代码和后端数据，Nginx 只需读取 dist。将 systemd 单元和 Nginx 的 http 配置放到主机相应配置目录，检查 `nginx -t` 和 gzip_static 模块后启用服务并重载。模板监听 8080，API 仅对外转发健康检查和数字逻辑查询。配置 HTTPS 与域名后再发布公开链接。

Windows 本地已验证核验接口与进程池。未实测 Linux 安装、systemd、Nginx、TLS、真实 2C2G3M 服务器和公网并发。

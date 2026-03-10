class OutlineVPN {
    constructor() {
        this.isConnected = false;
        this.proxyConfig = null;
        this.servers = [];
        this.currentServer = null;
        this.init();
    }

    async init() {
        const data = await chrome.storage.local.get(['servers', 'currentServer', 'isConnected']);
        this.servers = data.servers || [];
        this.currentServer = data.currentServer || null;
        this.isConnected = data.isConnected || false;

        if (this.isConnected && this.currentServer) {
            await this.connect(this.currentServer);
        }
    }

    async addServer(server) {
        if (!server.name || !server.host || !server.port) {
            throw new Error('Missing required server fields');
        }
        const servers = await this.getServers();
        servers.push({ ...server, id: Date.now() });
        await chrome.storage.local.set({ servers });
        this.servers = servers;
        return server;
    }

    async getServers() {
        const data = await chrome.storage.local.get('servers');
        return data.servers || [];
    }

    async removeServer(serverId) {
        const servers = await this.getServers();
        const filtered = servers.filter(s => s.id !== serverId);
        await chrome.storage.local.set({ servers: filtered });
        this.servers = filtered;

        if (this.currentServer?.id === serverId) {
            await this.disconnect();
        }
    }

    async connect(server) {
        try {
            if (!server.host || !server.port) {
                throw new Error('Invalid server configuration');
            }

            const proxyConfig = {
                mode: "fixed_servers",
                rules: {
                    singleProxy: {
                        scheme: "socks5",
                        host: server.host,
                        port: server.port
                    },
                    bypassList: ["localhost", "127.0.0.1"]
                }
            };

            await new Promise((resolve, reject) => {
                chrome.proxy.settings.set({
                    value: proxyConfig,
                    scope: "regular"
                }, () => {
                    if (chrome.runtime.lastError) {
                        reject(chrome.runtime.lastError);
                    } else {
                        resolve();
                    }
                });
            });

            this.isConnected = true;
            this.currentServer = server;
            this.proxyConfig = proxyConfig;
            await chrome.storage.local.set({ isConnected: true, currentServer: server });
            this.broadcastStatus();

            return { success: true, message: 'Connected to server: ' + server.name };
        } catch (error) {
            console.error('Connection failed:', error);
            throw error;
        }
    }

    async disconnect() {
        try {
            const proxyConfig = { mode: "direct" };
            await new Promise((resolve, reject) => {
                chrome.proxy.settings.set({
                    value: proxyConfig,
                    scope: "regular"
                }, () => {
                    if (chrome.runtime.lastError) {
                        reject(chrome.runtime.lastError);
                    } else {
                        resolve();
                    }
                });
            });

            this.isConnected = false;
            this.currentServer = null;
            this.proxyConfig = null;
            await chrome.storage.local.set({ isConnected: false, currentServer: null });
            this.broadcastStatus();

            return { success: true, message: 'Disconnected' };
        } catch (error) {
            console.error('Disconnection failed:', error);
            throw error;
        }
    }

    broadcastStatus() {
        chrome.runtime.sendMessage({
            type: 'STATUS_CHANGED',
            isConnected: this.isConnected,
            currentServer: this.currentServer
        }).catch(() => {});
    }

    getStatus() {
        return {
            isConnected: this.isConnected,
            currentServer: this.currentServer
        };
    }
}

const vpn = new OutlineVPN();

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    (async () => {
        try {
            switch (request.type) {
                case 'GET_STATUS':
                    sendResponse(vpn.getStatus());
                    break;
                case 'CONNECT':
                    const result = await vpn.connect(request.server);
                    sendResponse(result);
                    break;
                case 'DISCONNECT':
                    const disconnectResult = await vpn.disconnect();
                    sendResponse(disconnectResult);
                    break;
                case 'GET_SERVERS':
                    const servers = await vpn.getServers();
                    sendResponse({ servers });
                    break;
                case 'ADD_SERVER':
                    await vpn.addServer(request.server);
                    sendResponse({ success: true });
                    break;
                case 'REMOVE_SERVER':
                    await vpn.removeServer(request.serverId);
                    sendResponse({ success: true });
                    break;
                default:
                    sendResponse({ error: 'Unknown command' });
            }
        } catch (error) {
            sendResponse({ error: error.message });
        }
    })();
    return true;
});

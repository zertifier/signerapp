import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import net from 'net'

function ftpTestPlugin() {
  return {
    name: 'ftp-test-plugin',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === '/api/test-ftp' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { host, port, user, password } = JSON.parse(body);
              const result = await runFtpCheck({ host, port: parseInt(port) || 21, user, password });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message, logs: [{ text: `[SYSTEM] ❌ Error: ${err.message}`, type: 'error' }] }));
            }
          });
        } else if (req.url === '/api/upload-ftp' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { host, port, user, password, files } = JSON.parse(body);
              const result = await runFtpUpload({ host, port: parseInt(port) || 21, user, password, files });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message, logs: [{ text: `[SYSTEM] ❌ Error: ${err.message}`, type: 'error' }] }));
            }
          });
        } else if (req.url === '/api/delete-ftp' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { host, port, user, password, filenames } = JSON.parse(body);
              const result = await runFtpDelete({ host, port: parseInt(port) || 21, user, password, filenames });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message, logs: [{ text: `[SYSTEM] ❌ Error: ${err.message}`, type: 'error' }] }));
            }
          });
        } else if (req.url === '/api/fetch-web-credentials' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { domains, certFilename } = JSON.parse(body);
              const result = await runFetchWebCredentials({ domains, certFilename });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else if (req.url.startsWith('/api/compliance-check') && req.method === 'POST') {
          const urlParams = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          const ch = urlParams.searchParams.get('ch');
          const customEndpoint = urlParams.searchParams.get('endpoint');
          const vcId = urlParams.searchParams.get('vcid');
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const chEndpointMap = {
                'ch-circular-v3': 'https://circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
                'ch-cloudcarib-v3': 'https://gxdch-nas-dispatcher.cloudcarib.com/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
                'ch-gaiax-lab-v3': 'https://compliance-dispatcher.lab.gaia-x.eu/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
                'ch-pfalzkom-v2': 'https://compliance.pfalzkom-gxdch.de/v2/api/credential-offers/standard-compliance',
                'ch-deltadao-v2': 'https://www.delta-dao.com/compliance/v2/api/credential-offers/standard-compliance',
                'ch-tsystems-v2': 'https://gx-compliance.gxdch.dih.telekom.com/v2/api/credential-offers/standard-compliance',
                'ch-cispe-v2': 'https://compliance.cispe.gxdch.clouddataengine.io/v2/api/credential-offers/standard-compliance'
              };
              let targetEndpoint = customEndpoint || chEndpointMap[ch];
              if (!targetEndpoint) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: `Unknown Clearing House id: ${ch}` }));
                return;
              }
              if (vcId) {
                const sep = targetEndpoint.includes('?') ? '&' : '?';
                targetEndpoint = `${targetEndpoint}${sep}vcid=${encodeURIComponent(vcId)}`;
              }
              const trimmed = body.trim();
              const isJwt = !trimmed.startsWith('{') && trimmed.split('.').length === 3;
              const contentType = isJwt ? 'application/vp+jwt' : 'application/json';
              const fetchOpts = {
                method: 'POST',
                headers: {
                  'Content-Type': contentType,
                  'Accept': 'application/vc+jwt, application/json, text/plain'
                },
                body: trimmed
              };
              let response = await fetchWithTimeout(targetEndpoint, fetchOpts, 15000);
              let respText = await response.text();
              // Retry once on transient upstream 500 (e.g. remote JSON-LD context dereferencing glitch)
              if (response.status >= 500) {
                await new Promise(r => setTimeout(r, 1200));
                response = await fetchWithTimeout(targetEndpoint, fetchOpts, 15000);
                respText = await response.text();
              }
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: response.status === 200 || response.status === 201,
                status: response.status,
                endpoint: targetEndpoint,
                body: respText
              }));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else if (req.url === '/api/verify-did-certification' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { did, complianceUrl } = JSON.parse(body || '{}');
              const result = await runDidCertificationCheck({ did, complianceUrl });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else if (req.url === '/api/danube-verify' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { certUrl, certPem, credentialUrls } = JSON.parse(body || '{}');
              const result = await runDanubeVerification({ certUrl, certPem, credentialUrls });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else if (req.url === '/api/fetch-danube-bundle' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { baseUrl } = JSON.parse(body || '{}');
              const result = await runFetchDanubeBundle(baseUrl || 'https://zertifier.com/docs/danube/zertifier/main');
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else if (req.url === '/api/registry-sync') {
          (async () => {
            try {
              const result = await runRegistrySync();
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(result));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          })();
        } else if (req.url.startsWith('/api/proxy-notary') && req.method === 'GET') {
          (async () => {
            try {
              const urlParams = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
              const targetUrl = urlParams.searchParams.get('url');
              if (!targetUrl) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing target url parameter' }));
                return;
              }
              const response = await fetchWithTimeout(targetUrl, {
                headers: { 'Accept': 'application/vc+jwt, application/json, text/plain' }
              }, 12000);
              const data = await response.text();
              res.writeHead(response.status, {
                'Content-Type': 'text/plain; charset=utf-8',
                'Access-Control-Allow-Origin': '*'
              });
              res.end(data);
            } catch (fetchErr) {
              res.writeHead(502, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: fetchErr.message }));
            }
          })();
        } else if (req.url.startsWith('/api/proxy-did') && req.method === 'GET') {
          (async () => {
            try {
              const urlParams = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
              const targetUrl = urlParams.searchParams.get('url');
              if (!targetUrl) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Missing target url parameter' }));
                return;
              }
              const response = await fetchWithTimeout(targetUrl, { headers: { 'Accept': 'application/json' } }, 5000);
              const data = await response.text();
              res.writeHead(response.status, {
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
              });
              res.end(data);
            } catch (fetchErr) {
              res.writeHead(502, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: fetchErr.message }));
            }
          })();
        } else if (req.url === '/api/send-gas-request' && req.method === 'POST') {
          let body = '';
          req.on('data', chunk => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const { did, wallet, email, amount, notes } = JSON.parse(body || '{}');
              const requestRecord = {
                timestamp: new Date().toISOString(),
                recipient: 'josep@zertifier.com',
                applicantDid: did || '',
                walletAddress: wallet || '',
                contactEmail: email || '',
                requestedAmount: amount || '0.001 xDAI',
                notes: notes || ''
              };
              
              console.log('\n==================================================');
              console.log('📬 NOVA PETICIÓ DE GAS REBUDA PER A josep@zertifier.com:');
              console.log(JSON.stringify(requestRecord, null, 2));
              console.log('==================================================\n');

              try {
                const fs = await import('fs');
                fs.appendFileSync('gas_requests.log', JSON.stringify(requestRecord) + '\n');
              } catch (writeErr) {
                console.warn('Could not append to gas_requests.log:', writeErr.message);
              }

              res.writeHead(200, { 
                'Content-Type': 'application/json',
                'Access-Control-Allow-Origin': '*'
              });
              res.end(JSON.stringify({ 
                success: true, 
                message: 'Petició de gas registrada correctament per a josep@zertifier.com',
                record: requestRecord
              }));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, message: err.message }));
            }
          });
        } else {
          next();
        }
      });
    }
  }
}

function runFtpCheck({ host, port, user, password }) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const logs = [];
    let resolved = false;

    const addLog = (text, type = 'default') => {
      logs.push({ text, type });
    };

    const cleanupAndResolve = (success, message) => {
      if (resolved) return;
      resolved = true;
      socket.destroy();
      resolve({ success, message, logs });
    };

    socket.addLog = addLog;
    socket.setTimeout(8000); // 8 seconds timeout

    socket.on('error', (err) => {
      addLog(`[SYSTEM] ❌ Error de conexión: ${err.message}`, 'error');
      cleanupAndResolve(false, `Error de conexión: ${err.message}`);
    });

    socket.on('timeout', () => {
      addLog(`[SYSTEM] ❌ Tiempo de espera agotado (Timeout)`, 'error');
      cleanupAndResolve(false, 'Tiempo de espera de conexión agotado');
    });

    // Helper to send command and wait for response
    function sendCommand(socket, cmd) {
      return new Promise((resolveCmd, rejectCmd) => {
        let dataBuffer = '';
        
        function onData(chunk) {
          dataBuffer += chunk.toString();
          const lines = dataBuffer.split(/\r?\n/);
          if (lines.length <= 1) return;
          
          let lastLine = '';
          for (let i = 0; i < lines.length - 1; i++) {
            const line = lines[i].trim();
            if (line) {
              // Log server response
              socket.addLog(`[FTP Server] ${line}`, 'default');
              if (/^\d{3} /.test(line)) {
                lastLine = line;
              }
            }
          }
          dataBuffer = lines[lines.length - 1];
          
          if (lastLine) {
            socket.removeListener('data', onData);
            socket.removeListener('error', onError);
            const code = parseInt(lastLine.substring(0, 3));
            const message = lastLine.substring(4);
            resolveCmd({ code, message });
          }
        }
        
        function onError(err) {
          socket.removeListener('data', onData);
          socket.removeListener('error', onError);
          rejectCmd(err);
        }
        
        socket.on('data', onData);
        socket.on('error', onError);
        
        if (cmd) {
          const displayCmd = cmd.startsWith('PASS ') ? 'PASS ••••••••••••' : cmd.trim();
          socket.addLog(`[FTP Client] ${displayCmd}`, 'info');
          socket.write(cmd);
        }
      });
    }

    addLog(`[SYSTEM] Iniciando conexión TCP con ${host}:${port}...`, 'info');
    socket.connect(port, host, async () => {
      try {
        addLog(`[SYSTEM] Socket TCP establecido. Esperando saludo del servidor...`, 'info');
        
        // Wait for banner
        const banner = await sendCommand(socket, '');
        if (banner.code !== 220) {
          throw new Error(`Respuesta de saludo del servidor inesperada: ${banner.code}`);
        }

        // Send USER
        const userRes = await sendCommand(socket, `USER ${user}\r\n`);
        if (userRes.code === 331) {
          // Send PASS
          const passRes = await sendCommand(socket, `PASS ${password}\r\n`);
          if (passRes.code !== 230) {
            throw new Error(`Acceso denegado (530 Login incorrect).`);
          }
        } else if (userRes.code !== 230) {
          throw new Error(`Error al enviar el usuario: ${userRes.code} ${userRes.message}`);
        }

        addLog(`[SYSTEM] ✅ FTP session logged in successfully.`, 'success');

        // Reset path to root
        await sendCommand(socket, `CWD /\r\n`);

        // Step 1: Check if .well-known exists at root "/"
        addLog(`[SYSTEM] Searching for ".well-known" folder at FTP root "/"...`, 'info');
        const rootWkRes = await sendCommand(socket, `CWD .well-known\r\n`);
        
        if (rootWkRes.code === 250) {
          addLog(`[SYSTEM] ✅ Folder ".well-known" is accessible at FTP root "/"!`, 'success');
          await sendCommand(socket, `QUIT\r\n`);
          cleanupAndResolve(true, `FTP connection and .well-known directory verified successfully.`);
          return;
        }

        // Step 2: ".well-known" not at root. Search for web roots.
        addLog(`[SYSTEM] Folder ".well-known" not found at root. Scanning for common web roots...`, 'info');
        const webRoots = ['public_html', 'httpdocs', 'www', 'public', 'web'];
        let activeWebRoot = null;

        for (const root of webRoots) {
          await sendCommand(socket, `CWD /\r\n`);
          const cwdRes = await sendCommand(socket, `CWD ${root}\r\n`);
          if (cwdRes.code === 250) {
            activeWebRoot = root;
            addLog(`[SYSTEM] ✅ Web root folder detected: "/${root}"`, 'success');
            break;
          }
        }

        if (activeWebRoot) {
          // Check if .well-known exists inside this web root
          addLog(`[SYSTEM] Searching for ".well-known" folder inside "/${activeWebRoot}"...`, 'info');
          const wkRes = await sendCommand(socket, `CWD .well-known\r\n`);
          
          if (wkRes.code === 250) {
            addLog(`[SYSTEM] ✅ Folder ".well-known" is accessible inside "/${activeWebRoot}"!`, 'success');
            await sendCommand(socket, `QUIT\r\n`);
            cleanupAndResolve(true, `FTP connection and .well-known directory verified successfully.`);
            return;
          } else {
            // Folder doesn't exist inside this web root, create it!
            addLog(`[SYSTEM] ⚠️ Folder ".well-known" does not exist inside "/${activeWebRoot}". Creating it automatically...`, 'info');
            const mkdRes = await sendCommand(socket, `MKD .well-known\r\n`);
            if (mkdRes.code === 257 || mkdRes.code === 250 || mkdRes.code === 200) {
              addLog(`[SYSTEM] ✅ Folder ".well-known" created successfully inside "/${activeWebRoot}"!`, 'success');
              await sendCommand(socket, `QUIT\r\n`);
              cleanupAndResolve(true, `Folder .well-known created successfully in /${activeWebRoot}.`);
              return;
            } else {
              addLog(`[SYSTEM] ❌ Failed to create folder ".well-known" (Code: ${mkdRes.code}). Please check FTP write permissions.`, 'error');
              await sendCommand(socket, `QUIT\r\n`);
              cleanupAndResolve(false, `Could not create folder .well-known inside /${activeWebRoot}`);
              return;
            }
          }
        } else {
          // No web root found, create it in the root FTP folder "/"
          addLog(`[SYSTEM] No common web root folders detected. Creating ".well-known" at FTP root "/"...`, 'info');
          await sendCommand(socket, `CWD /\r\n`);
          const mkdRes = await sendCommand(socket, `MKD .well-known\r\n`);
          if (mkdRes.code === 257 || mkdRes.code === 250 || mkdRes.code === 200) {
            addLog(`[SYSTEM] ✅ Folder ".well-known" created successfully at root "/"!`, 'success');
            await sendCommand(socket, `QUIT\r\n`);
            cleanupAndResolve(true, `Folder .well-known created successfully at root.`);
            return;
          } else {
            addLog(`[SYSTEM] ❌ Failed to create folder ".well-known" at root (Code: ${mkdRes.code}).`, 'error');
            await sendCommand(socket, `QUIT\r\n`);
            cleanupAndResolve(false, `Could not create folder .well-known at root.`);
            return;
          }
        }
      } catch (err) {
        addLog(`[SYSTEM] ❌ Error during FTP verification: ${err.message}`, 'error');
        try {
          await sendCommand(socket, `QUIT\r\n`);
        } catch (e) {}
        cleanupAndResolve(false, err.message);
      }
    });
  });
}

function runFtpUpload({ host, port, user, password, files }) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const logs = [];
    let resolved = false;

    const addLog = (text, type = 'default') => {
      logs.push({ text, type });
    };

    const cleanupAndResolve = (success, message) => {
      if (resolved) return;
      resolved = true;
      socket.destroy();
      resolve({ success, message, logs });
    };

    socket.addLog = addLog;
    socket.setTimeout(15000); // 15 seconds timeout

    socket.on('error', (err) => {
      addLog(`[SYSTEM] ❌ Connection error: ${err.message}`, 'error');
      cleanupAndResolve(false, `Connection error: ${err.message}`);
    });

    socket.on('timeout', () => {
      addLog(`[SYSTEM] ❌ Connection timeout`, 'error');
      cleanupAndResolve(false, 'Connection timeout');
    });

    // Helper to send command and wait for response
    function sendCommand(socket, cmd) {
      return new Promise((resolveCmd, rejectCmd) => {
        let dataBuffer = '';
        
        function onData(chunk) {
          dataBuffer += chunk.toString();
          const lines = dataBuffer.split(/\r?\n/);
          if (lines.length <= 1) return;
          
          let lastLine = '';
          for (let i = 0; i < lines.length - 1; i++) {
            const line = lines[i].trim();
            if (line) {
              socket.addLog(`[FTP Server] ${line}`, 'default');
              if (/^\d{3} /.test(line)) {
                lastLine = line;
              }
            }
          }
          dataBuffer = lines[lines.length - 1];
          
          if (lastLine) {
            socket.removeListener('data', onData);
            socket.removeListener('error', onError);
            const code = parseInt(lastLine.substring(0, 3));
            const message = lastLine.substring(4);
            resolveCmd({ code, message });
          }
        }
        
        function onError(err) {
          socket.removeListener('data', onData);
          socket.removeListener('error', onError);
          rejectCmd(err);
        }
        
        socket.on('data', onData);
        socket.on('error', onError);
        
        if (cmd) {
          const displayCmd = cmd.startsWith('PASS ') ? 'PASS ••••••••••••' : cmd.trim();
          socket.addLog(`[FTP Client] ${displayCmd}`, 'info');
          socket.write(cmd);
        }
      });
    }

    addLog(`[SYSTEM] Initiating TCP upload connection with ${host}:${port}...`, 'info');
    socket.connect(port, host, async () => {
      try {
        addLog(`[SYSTEM] TCP Socket established. Waiting for server greeting...`, 'info');
        
        // Wait for banner
        const banner = await sendCommand(socket, '');
        if (banner.code !== 220) {
          throw new Error(`Unexpected server greeting response: ${banner.code}`);
        }

        // Send USER
        const userRes = await sendCommand(socket, `USER ${user}\r\n`);
        if (userRes.code === 331) {
          // Send PASS
          const passRes = await sendCommand(socket, `PASS ${password}\r\n`);
          if (passRes.code !== 230) {
            throw new Error(`Access denied (530 Login incorrect).`);
          }
        } else if (userRes.code !== 230) {
          throw new Error(`Error sending username: ${userRes.code} ${userRes.message}`);
        }

        addLog(`[SYSTEM] ✅ FTP session logged in successfully.`, 'success');

        // Reset path to root
        await sendCommand(socket, `CWD /\r\n`);

        // Step 1: Check if .well-known exists at root "/"
        addLog(`[SYSTEM] Searching for ".well-known" folder at FTP root "/"...`, 'info');
        const rootWkRes = await sendCommand(socket, `CWD .well-known\r\n`);
        let inWk = false;

        if (rootWkRes.code === 250) {
          addLog(`[SYSTEM] ✅ Folder ".well-known" found at FTP root "/"!`, 'success');
          inWk = true;
        } else {
          // Step 2: ".well-known" not at root. Search for web roots.
          addLog(`[SYSTEM] Folder ".well-known" not found at root. Scanning for common web roots...`, 'info');
          const webRoots = ['public_html', 'httpdocs', 'www', 'public', 'web'];
          let activeWebRoot = null;

          for (const root of webRoots) {
            await sendCommand(socket, `CWD /\r\n`);
            const cwdRes = await sendCommand(socket, `CWD ${root}\r\n`);
            if (cwdRes.code === 250) {
              activeWebRoot = root;
              addLog(`[SYSTEM] ✅ Web root folder detected: "/${root}"`, 'success');
              break;
            }
          }

          if (activeWebRoot) {
            // Check if .well-known exists inside this web root
            addLog(`[SYSTEM] Searching for ".well-known" folder inside "/${activeWebRoot}"...`, 'info');
            const wkRes = await sendCommand(socket, `CWD .well-known\r\n`);
            
            if (wkRes.code === 250) {
              addLog(`[SYSTEM] ✅ Folder ".well-known" found inside "/${activeWebRoot}"!`, 'success');
              inWk = true;
            } else {
              // Folder doesn't exist inside this web root, create it!
              addLog(`[SYSTEM] ⚠️ Folder ".well-known" does not exist inside "/${activeWebRoot}". Creating it automatically...`, 'info');
              const mkdRes = await sendCommand(socket, `MKD .well-known\r\n`);
              if (mkdRes.code === 257 || mkdRes.code === 250 || mkdRes.code === 200) {
                addLog(`[SYSTEM] ✅ Folder ".well-known" created successfully at "/${activeWebRoot}/.well-known"!`, 'success');
                const cwdWk = await sendCommand(socket, `CWD .well-known\r\n`);
                if (cwdWk.code === 250) {
                  inWk = true;
                }
              } else {
                throw new Error(`Failed to create folder ".well-known" inside /${activeWebRoot} (Code: ${mkdRes.code}).`);
              }
            }
          } else {
            // No web root found, create it in the root FTP folder "/"
            addLog(`[SYSTEM] No common web root folders detected. Creating ".well-known" at FTP root "/"...`, 'info');
            await sendCommand(socket, `CWD /\r\n`);
            const mkdRes = await sendCommand(socket, `MKD .well-known\r\n`);
            if (mkdRes.code === 257 || mkdRes.code === 250 || mkdRes.code === 200) {
              addLog(`[SYSTEM] ✅ Folder ".well-known" created successfully at root "/"!`, 'success');
              const cwdWk = await sendCommand(socket, `CWD .well-known\r\n`);
              if (cwdWk.code === 250) {
                inWk = true;
              }
            } else {
              throw new Error(`Failed to create folder ".well-known" at root (Code: ${mkdRes.code}).`);
            }
          }
        }

        if (!inWk) {
          throw new Error('Could not enter or create the target directory ".well-known"');
        }

        // We are now inside the .well-known directory. Let's upload all files one by one.
        for (const file of files) {
          addLog(`[SYSTEM] Preparing to upload file "${file.filename}"...`, 'info');
          
          // Request passive mode
          const pasvRes = await sendCommand(socket, `PASV\r\n`);
          if (pasvRes.code !== 227) {
            throw new Error(`Failed to enter passive mode: ${pasvRes.code} ${pasvRes.message}`);
          }

          // Parse host and port from (h1,h2,h3,h4,p1,p2)
          const pasvMatch = pasvRes.message.match(/\((\d+),(\d+),(\d+),(\d+),(\d+),(\d+)\)/);
          if (!pasvMatch) {
            throw new Error(`Failed to parse PASV response: ${pasvRes.message}`);
          }
          const dataPort = (parseInt(pasvMatch[5]) * 256) + parseInt(pasvMatch[6]);
          
          addLog(`[SYSTEM] Data channel port parsed: ${dataPort}. Opening data socket...`, 'info');
          
          const dataSocket = new net.Socket();
          dataSocket.setTimeout(10000);
          
          const dataConnectPromise = new Promise((resolveDataConn, rejectDataConn) => {
            dataSocket.connect(dataPort, host, () => {
              addLog(`[SYSTEM] Data channel socket connected successfully.`, 'info');
              resolveDataConn();
            });
            dataSocket.on('error', (err) => {
              rejectDataConn(err);
            });
            dataSocket.on('timeout', () => {
              rejectDataConn(new Error('Data channel connection timed out'));
            });
          });

          await dataConnectPromise;

          // Send STOR command
          const storRes = await sendCommand(socket, `STOR ${file.filename}\r\n`);
          if (storRes.code !== 150 && storRes.code !== 125) {
            throw new Error(`STOR command failed: ${storRes.code} ${storRes.message}`);
          }

          // Write file content and end the data channel
          addLog(`[SYSTEM] Sending file data for "${file.filename}"...`, 'info');
          dataSocket.write(file.content);
          dataSocket.end();
          
          // Wait for 226 transfer complete response
          const completeRes = await sendCommand(socket, '');
          if (completeRes.code !== 226 && completeRes.code !== 250) {
            throw new Error(`File upload confirmation failed: ${completeRes.code} ${completeRes.message}`);
          }

          addLog(`[SYSTEM] ✅ File "${file.filename}" uploaded successfully!`, 'success');
        }

        addLog(`[SYSTEM] All files uploaded successfully. Closing FTP connection...`, 'success');
        await sendCommand(socket, `QUIT\r\n`);
        cleanupAndResolve(true, `All files uploaded successfully.`);

      } catch (err) {
        addLog(`[SYSTEM] ❌ Error during FTP upload: ${err.message}`, 'error');
        try {
          await sendCommand(socket, `QUIT\r\n`);
        } catch (e) {}
        cleanupAndResolve(false, err.message);
      }
    });
  });
}

function runFtpDelete({ host, port, user, password, filenames }) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const logs = [];
    let resolved = false;

    const addLog = (text, type = 'default') => {
      logs.push({ text, type });
    };

    const cleanupAndResolve = (success, message) => {
      if (resolved) return;
      resolved = true;
      socket.destroy();
      resolve({ success, message, logs });
    };

    socket.addLog = addLog;
    socket.setTimeout(15000); // 15 seconds timeout

    socket.on('error', (err) => {
      addLog(`[SYSTEM] ❌ Connection error: ${err.message}`, 'error');
      cleanupAndResolve(false, `Connection error: ${err.message}`);
    });

    socket.on('timeout', () => {
      addLog(`[SYSTEM] ❌ Connection timeout`, 'error');
      cleanupAndResolve(false, 'Connection timeout');
    });

    // Helper to send command and wait for response
    function sendCommand(socket, cmd) {
      return new Promise((resolveCmd, rejectCmd) => {
        let dataBuffer = '';
        
        function onData(chunk) {
          dataBuffer += chunk.toString();
          const lines = dataBuffer.split(/\r?\n/);
          if (lines.length <= 1) return;
          
          let lastLine = '';
          for (let i = 0; i < lines.length - 1; i++) {
            const line = lines[i].trim();
            if (line) {
              socket.addLog(`[FTP Server] ${line}`, 'default');
              if (/^\d{3} /.test(line)) {
                lastLine = line;
              }
            }
          }
          dataBuffer = lines[lines.length - 1];
          
          if (lastLine) {
            socket.removeListener('data', onData);
            socket.removeListener('error', onError);
            const code = parseInt(lastLine.substring(0, 3));
            const message = lastLine.substring(4);
            resolveCmd({ code, message });
          }
        }
        
        function onError(err) {
          socket.removeListener('data', onData);
          socket.removeListener('error', onError);
          rejectCmd(err);
        }
        
        socket.on('data', onData);
        socket.on('error', onError);
        
        if (cmd) {
          const displayCmd = cmd.startsWith('PASS ') ? 'PASS ••••••••••••' : cmd.trim();
          socket.addLog(`[FTP Client] ${displayCmd}`, 'info');
          socket.write(cmd);
        }
      });
    }

    addLog(`[SYSTEM] Initiating TCP delete connection with ${host}:${port}...`, 'info');
    socket.connect(port, host, async () => {
      try {
        addLog(`[SYSTEM] TCP Socket established. Waiting for server greeting...`, 'info');
        
        // Wait for banner
        const banner = await sendCommand(socket, '');
        if (banner.code !== 220) {
          throw new Error(`Unexpected server greeting response: ${banner.code}`);
        }

        // Send USER
        const userRes = await sendCommand(socket, `USER ${user}\r\n`);
        if (userRes.code === 331) {
          // Send PASS
          const passRes = await sendCommand(socket, `PASS ${password}\r\n`);
          if (passRes.code !== 230) {
            throw new Error(`Access denied (530 Login incorrect).`);
          }
        } else if (userRes.code !== 230) {
          throw new Error(`Error sending username: ${userRes.code} ${userRes.message}`);
        }

        addLog(`[SYSTEM] ✅ FTP session logged in successfully.`, 'success');

        // Reset path to root
        await sendCommand(socket, `CWD /\r\n`);

        // Step 1: Check if .well-known exists at root "/"
        addLog(`[SYSTEM] Searching for ".well-known" folder at FTP root "/"...`, 'info');
        const rootWkRes = await sendCommand(socket, `CWD .well-known\r\n`);
        let inWk = false;

        if (rootWkRes.code === 250) {
          addLog(`[SYSTEM] ✅ Folder ".well-known" found at FTP root "/"!`, 'success');
          inWk = true;
        } else {
          // Step 2: ".well-known" not at root. Search for web roots.
          addLog(`[SYSTEM] Folder ".well-known" not found at root. Scanning for common web roots...`, 'info');
          const webRoots = ['public_html', 'httpdocs', 'www', 'public', 'web'];
          let activeWebRoot = null;

          for (const root of webRoots) {
            await sendCommand(socket, `CWD /\r\n`);
            const cwdRes = await sendCommand(socket, `CWD ${root}\r\n`);
            if (cwdRes.code === 250) {
              activeWebRoot = root;
              addLog(`[SYSTEM] ✅ Web root folder detected: "/${root}"`, 'success');
              break;
            }
          }

          if (activeWebRoot) {
            // Check if .well-known exists inside this web root
            addLog(`[SYSTEM] Searching for ".well-known" folder inside "/${activeWebRoot}"...`, 'info');
            const wkRes = await sendCommand(socket, `CWD .well-known\r\n`);
            
            if (wkRes.code === 250) {
              addLog(`[SYSTEM] ✅ Folder ".well-known" found inside "/${activeWebRoot}"!`, 'success');
              inWk = true;
            }
          }
        }

        if (!inWk) {
          addLog(`[SYSTEM] ⚠️ Target folder ".well-known" not found. Nothing to delete.`, 'warning');
          await sendCommand(socket, `QUIT\r\n`);
          cleanupAndResolve(true, `No .well-known folder found. No files deleted.`);
          return;
        }

        // We are now inside the .well-known directory. Let's delete each file.
        for (const filename of filenames) {
          addLog(`[SYSTEM] Deleting file "${filename}"...`, 'info');
          const deleRes = await sendCommand(socket, `DELE ${filename}\r\n`);
          if (deleRes.code === 250) {
            addLog(`[SYSTEM] ✅ File "${filename}" deleted successfully from FTP.`, 'success');
          } else {
            addLog(`[SYSTEM] ⚠️ File "${filename}" could not be deleted (Code: ${deleRes.code}). It might not exist.`, 'warning');
          }
        }

        addLog(`[SYSTEM] FTP file deletion cleanup completed. Closing FTP connection...`, 'success');
        await sendCommand(socket, `QUIT\r\n`);
        cleanupAndResolve(true, `Files deleted from FTP successfully.`);

      } catch (err) {
        addLog(`[SYSTEM] ❌ Error during FTP deletion: ${err.message}`, 'error');
        try {
          await sendCommand(socket, `QUIT\r\n`);
        } catch (e) {}
        cleanupAndResolve(false, err.message);
      }
    });
  });
}

async function fetchWithTimeout(url, options = {}, timeout = 4000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    throw err;
  }
}

async function runFetchWebCredentials({ domains, certFilename }) {
  const cleanDomains = [];
  if (Array.isArray(domains)) {
    for (const d of domains) {
      if (!d) continue;
      const trimmed = d.trim();
      if (!trimmed) continue;
      if (!cleanDomains.includes(trimmed)) {
        cleanDomains.push(trimmed);
      }
      // If it starts with ftp., add a version without ftp.
      if (trimmed.startsWith('ftp.')) {
        const withoutFtp = trimmed.substring(4);
        if (!cleanDomains.includes(withoutFtp)) {
          cleanDomains.push(withoutFtp);
        }
      }
    }
  }

  for (const domain of cleanDomains) {
    const protocols = ['https', 'http'];
    const pathVariants = ['v2/.well-known', '.well-known'];
    for (const proto of protocols) {
      for (const pathVar of pathVariants) {
        try {
          const baseUrl = `${proto}://${domain}/${pathVar}`;

          const testRes = await fetchWithTimeout(`${baseUrl}/did.json`, {}, 3000);
          if (testRes.status !== 200) {
            continue;
          }

          // Try to fetch certificate from candidate names (prioritize firma.pem)
          const certCandidates = [];
          if (certFilename) certCandidates.push(certFilename);
          if (!certCandidates.includes('firma.pem')) certCandidates.push('firma.pem');
          if (!certCandidates.includes('certificate.pem')) certCandidates.push('certificate.pem');

          let certText = '';
          let certFilenameUsed = 'certificate.pem';

          for (const candidate of certCandidates) {
            if (!candidate) continue;
            try {
              const certRes = await fetchWithTimeout(`${baseUrl}/${candidate}`, {}, 3000);
              if (certRes.status === 200) {
                certText = await certRes.text();
                certFilenameUsed = candidate;
                break;
              }
            } catch (e) {
              // ignore and try next
            }
          }

          if (!certText) {
            continue; // certificate is mandatory, skip this domain/proto if not found
          }

          const files = {
            cert: certText,
            certFilename: certFilenameUsed
          };

          const mandatoryFiles = [
            { key: 'did', name: 'did.json', parseJson: true },
            { key: 'legalPersonVC', name: 'legalPersonVC.json', parseJson: true },
            { key: 'issuerTermsVC', name: 'issuerTermsVC.json', parseJson: true },
            { key: 'notaryVC', name: 'notaryVC.json', parseJson: true },
            { key: 'presentationVP', name: 'presentationVP.json', parseJson: true }
          ];

          let hasError = false;
          for (const file of mandatoryFiles) {
            const fileRes = await fetchWithTimeout(`${baseUrl}/${file.name}`, {}, 3000);
            if (fileRes.status !== 200) {
              hasError = true;
              break;
            }
            const text = await fileRes.text();
            if (file.parseJson) {
              files[file.key] = JSON.parse(text);
            } else {
              files[file.key] = text;
            }
          }

          if (hasError) {
            continue;
          }

          try {
            const compRes = await fetchWithTimeout(`${baseUrl}/complianceVC.json`, {}, 2000);
            if (compRes.status === 200) {
              const compText = await compRes.text();
              files['complianceVC'] = JSON.parse(compText);
            }
          } catch (e) {
            // ignore
          }

          return {
            success: true,
            domain,
            proto,
            files
          };

        } catch (err) {
          // Continue to next protocol/domain
        }
      }
    }
  }

  return {
    success: false,
    message: 'Could not find or fetch complete credentials on any candidate domains.'
  };
}

function decodeJwtToCredentialObject(jwtText) {
  const trimmed = (jwtText || '').trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3) return null;
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  return {
    ...payload,
    _jwt: {
      jwt: trimmed,
      header,
      payload,
      signature: parts[2],
      parts: { headerB64: parts[0], payloadB64: parts[1], signatureB64: parts[2] }
    },
    proof: {
      type: 'JsonWebSignature2020',
      verificationMethod: header.kid || `${payload.issuer || header.iss}#X509-JWK`,
      created: payload.validFrom || new Date().toISOString(),
      proofValue: parts[2]
    }
  };
}

async function runFetchDanubeBundle(baseUrl) {
  const cleanBase = (baseUrl || 'https://zertifier.com/docs/danube/zertifier/main').replace(/\/+$/, '');
  const [didRes, certRes, lpRes, tcRes, lrnRes, vpRes, compJwtRes] = await Promise.all([
    fetchWithTimeout(`${cleanBase}/did.json`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/cert.pem`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/legalPerson.jwt`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/termsAndConditions.jwt`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/legalRegistrationNumber.jwt`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/verifiablePresentation.jwt`, {}, 8000),
    fetchWithTimeout(`${cleanBase}/compliance.jwt`, {}, 8000).catch(() => null)
  ]);

  if (!didRes.ok || !certRes.ok || !lpRes.ok || !tcRes.ok || !lrnRes.ok || !vpRes.ok) {
    throw new Error(`Could not fetch complete Danube bundle from ${cleanBase}`);
  }

  const did = await didRes.json();
  const cert = await certRes.text();
  const legalPersonVC = decodeJwtToCredentialObject(await lpRes.text());
  const issuerTermsVC = decodeJwtToCredentialObject(await tcRes.text());
  const notaryVC = decodeJwtToCredentialObject(await lrnRes.text());
  const presentationVP = decodeJwtToCredentialObject(await vpRes.text());
  let complianceVC = null;
  if (compJwtRes && compJwtRes.ok) {
    complianceVC = decodeJwtToCredentialObject(await compJwtRes.text());
  }

  return {
    success: true,
    baseUrl: cleanBase,
    did: did.id,
    files: {
      did,
      cert,
      certFilename: 'cert.pem',
      legalPersonVC,
      issuerTermsVC,
      notaryVC,
      presentationVP,
      complianceVC
    }
  };
}

function resolveDidWebToBaseUrl(did) {
  const clean = (did || '').trim();
  if (!clean.startsWith('did:web:')) return null;
  const parts = clean.replace(/^did:web:/, '').split(':').filter(Boolean);
  if (parts.length === 0) return null;
  const domain = decodeURIComponent(parts[0]);
  if (parts.length === 1) {
    return { baseUrl: `https://${domain}/.well-known`, didUrl: `https://${domain}/.well-known/did.json` };
  }
  const sub = parts.slice(1).map(decodeURIComponent).join('/');
  return { baseUrl: `https://${domain}/${sub}`, didUrl: `https://${domain}/${sub}/did.json` };
}

async function runDidCertificationCheck({ did, complianceUrl }) {
  const cleanDid = (did || '').trim();
  const resolved = resolveDidWebToBaseUrl(cleanDid);
  if (!resolved) {
    return { success: false, message: 'Format de DID invàlid. Ha de començar per did:web:' };
  }

  const basicFunctionsNodes = [
    { id: 'bf-lab-v3', name: 'Gaia-X Lab', endpoint: 'https://basic-functions.lab.gaia-x.eu/v3' },
    { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', endpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3' },
    { id: 'bf-circular-v3', name: 'Circular Solution Services', endpoint: 'https://circularsolution.services/gxdch/basic-functions/v3' }
  ];

  const trustAnchorRegistries = [
    { id: 'reg-lab-v2', name: 'Gaia-X Lab Registry v2', endpoint: 'https://registry.lab.gaia-x.eu/v2' },
    { id: 'reg-pfalzkom-v2', name: 'Pfalzkom Registry v2', endpoint: 'https://registry.pfalzkom-gxdch.de/v2' },
    { id: 'reg-circular-v2', name: 'Circular Solution Services Registry v2', endpoint: 'https://circularsolution.services/gxdch/registry/v2' },
    { id: 'reg-tsystems-v2', name: 'T-Systems / Telekom Registry v2', endpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2' },
    { id: 'reg-deltadao-v2', name: 'deltaDAO Registry v2', endpoint: 'https://www.delta-dao.com/registry/v2' }
  ];

  // 1. Fetch DID Document, compliance.jwt, and cert.pem from hosting
  let didDoc = null;
  let didDocStatus = 0;
  try {
    const r = await fetchWithTimeout(resolved.didUrl, {}, 8000);
    didDocStatus = r.status;
    if (r.ok) didDoc = await r.json();
  } catch {}

  const targetComplianceUrl = (complianceUrl || '').trim() || `${resolved.baseUrl}/compliance.jwt`;
  let complianceJwt = null;
  let complianceFetchStatus = 0;
  try {
    const r = await fetchWithTimeout(targetComplianceUrl, {}, 8000);
    complianceFetchStatus = r.status;
    if (r.ok) {
      const txt = (await r.text()).trim();
      if (txt.split('.').length === 3) {
        complianceJwt = txt;
      }
    }
  } catch {}

  let certPem = null;
  const certUrlCandidates = [
    didDoc?.verificationMethod?.[0]?.publicKeyJwk?.x5u,
    `${resolved.baseUrl}/cert.pem`,
    `${resolved.baseUrl}/x509CertificateChain.pem`
  ].filter(Boolean);

  for (const cUrl of certUrlCandidates) {
    try {
      const r = await fetchWithTimeout(cUrl, {}, 6000);
      if (r.ok) {
        const txt = await r.text();
        if (txt.includes('-----BEGIN CERTIFICATE-----')) {
          certPem = txt;
          break;
        }
      }
    } catch {}
  }

  // 2. Call all 3 Basic Functions v3 nodes in parallel: DID verification + Compliance verification
  const basicFunctionsResults = await Promise.all(
    basicFunctionsNodes.map(async (node) => {
      // 2a. DID verification: GET /api/did/{did}/verification
      let didVerify = { valid: false, status: 0, errors: [] };
      try {
        const r = await fetchWithTimeout(`${node.endpoint}/api/did/${encodeURIComponent(cleanDid)}/verification`, {}, 10000);
        const txt = await r.text();
        let parsed = null;
        try { parsed = JSON.parse(txt); } catch {}
        didVerify = {
          valid: r.ok && parsed?.valid === true,
          status: r.status,
          errors: parsed?.errors || (r.ok ? [] : [parsed?.message || `HTTP ${r.status}`])
        };
      } catch (e) {
        didVerify = { valid: false, status: 0, errors: [e.message] };
      }

      // 2b. Compliance verification: POST /api/jwt/compliance-verification
      let complianceVerify = { valid: false, status: 0, errors: [], result: null };
      if (complianceJwt) {
        try {
          const r = await fetchWithTimeout(`${node.endpoint}/api/jwt/compliance-verification`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/vc+jwt', 'Accept': 'application/json' },
            body: complianceJwt
          }, 12000);
          const txt = await r.text();
          let parsed = null;
          try { parsed = JSON.parse(txt); } catch {}
          complianceVerify = {
            valid: (r.status === 200 || r.status === 201) && parsed?.valid === true,
            status: r.status,
            errors: parsed?.errors || (parsed?.valid ? [] : [parsed?.message || `HTTP ${r.status}`]),
            result: parsed?.result || null
          };
        } catch (e) {
          complianceVerify = { valid: false, status: 0, errors: [e.message], result: null };
        }
      } else {
        complianceVerify = {
          valid: false,
          status: complianceFetchStatus || 404,
          errors: [`No s'ha trobat compliance.jwt a ${targetComplianceUrl} (HTTP ${complianceFetchStatus || 404})`]
        };
      }

      return {
        ...node,
        didVerify,
        complianceVerify
      };
    })
  );

  // 3. Call all 5 Trust Anchor Registries v2 in parallel
  const trustAnchorResults = await Promise.all(
    trustAnchorRegistries.map(async (reg) => {
      if (!certPem) {
        return { ...reg, ok: false, status: 0, error: 'No cert.pem trobat al hosting' };
      }
      try {
        const r = await fetchWithTimeout(`${reg.endpoint}/api/trustAnchor/chain`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ certs: certPem })
        }, 8000);
        const txt = await r.text();
        let parsed = null;
        try { parsed = JSON.parse(txt); } catch {}
        const ok = r.status === 200 && (parsed?.result === true || parsed === true);
        return { ...reg, ok, status: r.status, result: parsed?.result ?? ok };
      } catch (e) {
        return { ...reg, ok: false, status: 0, error: e.message };
      }
    })
  );

  // 4. Check if this DID is an official Gaia-X Accredited Trusted Issuer (Registry / Clearing House / Notary / Dispatcher / Basic Functions)
  let trustedIssuerMatch = null;
  try {
    const tiRes = await fetchWithTimeout('https://registry.lab.gaia-x.eu/v2/api/trusted-issuers', {}, 6000);
    if (tiRes.ok) {
      const tiData = await tiRes.json();
      const didHostPath = cleanDid.replace(/^did:web:/, '').replace(/:/g, '/').toLowerCase();
      const matchedRoles = [];
      for (const [role, entries] of Object.entries(tiData || {})) {
        if (!Array.isArray(entries)) continue;
        const found = entries.find(entry => {
          const norm = String(entry).replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
          return norm === didHostPath || didHostPath.startsWith(norm + '/') || norm.startsWith(didHostPath + '/');
        });
        if (found) {
          matchedRoles.push({ role, endpoint: found });
        }
      }
      if (matchedRoles.length > 0) {
        trustedIssuerMatch = {
          accredited: true,
          roles: matchedRoles,
          registryUrl: 'https://registry.lab.gaia-x.eu/v2/api/trusted-issuers'
        };
      }
    }
  } catch {}

  const validComplianceNodes = basicFunctionsResults.filter(n => n.complianceVerify.valid);
  const validDidNodes = basicFunctionsResults.filter(n => n.didVerify.valid);
  const validTrustAnchors = trustAnchorResults.filter(r => r.ok);
  const firstComplianceResult = validComplianceNodes[0]?.complianceVerify?.result || null;
  const isAccreditedIssuer = !!trustedIssuerMatch?.accredited && validDidNodes.length > 0;

  return {
    success: true,
    checkedAt: new Date().toISOString(),
    did: cleanDid,
    didUrl: resolved.didUrl,
    didDocStatus,
    complianceUrl: targetComplianceUrl,
    complianceFound: !!complianceJwt,
    complianceFetchStatus,
    certified: validComplianceNodes.length > 0 || isAccreditedIssuer,
    isAccreditedIssuer,
    trustedIssuerMatch,
    didValid: validDidNodes.length > 0,
    scores: {
      did: `${validDidNodes.length}/${basicFunctionsResults.length}`,
      compliance: `${validComplianceNodes.length}/${basicFunctionsResults.length}`,
      trustAnchor: `${validTrustAnchors.length}/${trustAnchorResults.length}`
    },
    complianceSummary: firstComplianceResult ? {
      id: firstComplianceResult.id,
      type: firstComplianceResult.type,
      issuer: firstComplianceResult.issuer,
      validFrom: firstComplianceResult.validFrom,
      validUntil: firstComplianceResult.validUntil,
      labelLevel: firstComplianceResult.credentialSubject?.['gx:labelLevel'],
      engineVersion: firstComplianceResult.credentialSubject?.['gx:engineVersion'],
      rulesVersion: firstComplianceResult.credentialSubject?.['gx:rulesVersion'],
      compliantCredentials: firstComplianceResult.credentialSubject?.['gx:compliantCredentials'] || [],
      validatedCriteria: firstComplianceResult.credentialSubject?.['gx:validatedCriteria'] || []
    } : null,
    basicFunctionsResults,
    trustAnchorResults
  };
}

async function runDanubeVerification({ certUrl, certPem, credentialUrls }) {
  const basicFunctionsNodes = [
    { id: 'bf-lab-v3', name: 'Gaia-X Lab (Basic Functions v3)', endpoint: 'https://basic-functions.lab.gaia-x.eu/v3' },
    { id: 'bf-pfalzkom-v3', name: 'Pfalzkom (Basic Functions v3)', endpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3' },
    { id: 'bf-circular-v3', name: 'Circular Solution Services (Basic Functions v3)', endpoint: 'https://circularsolution.services/gxdch/basic-functions/v3' }
  ];

  const trustAnchorRegistries = [
    { id: 'reg-lab-v2', name: 'Gaia-X Lab Registry v2', endpoint: 'https://registry.lab.gaia-x.eu/v2' },
    { id: 'reg-pfalzkom-v2', name: 'Pfalzkom Registry v2', endpoint: 'https://registry.pfalzkom-gxdch.de/v2' },
    { id: 'reg-circular-v2', name: 'Circular Solution Services Registry v2', endpoint: 'https://circularsolution.services/gxdch/registry/v2' },
    { id: 'reg-tsystems-v2', name: 'T-Systems / Telekom Registry v2', endpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2' },
    { id: 'reg-deltadao-v2', name: 'deltaDAO Registry v2', endpoint: 'https://www.delta-dao.com/registry/v2' }
  ];

  // Resolve PEM if certUrl provided
  let effectiveCertPem = certPem || '';
  if (!effectiveCertPem && certUrl) {
    const cRes = await fetchWithTimeout(certUrl, {}, 8000);
    if (cRes.ok) effectiveCertPem = await cRes.text();
  }

  // 1. Trust Anchor Registry checks (5/5 registries)
  const trustAnchorResults = await Promise.all(
    trustAnchorRegistries.map(async (reg) => {
      if (!effectiveCertPem) {
        return { ...reg, ok: false, status: 0, result: false, error: 'No certificate PEM provided' };
      }
      try {
        const res = await fetchWithTimeout(`${reg.endpoint}/api/trustAnchor/chain`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ certs: effectiveCertPem })
        }, 8000);
        const text = await res.text();
        let parsed = null;
        try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
        const ok = res.status === 200 && (parsed?.result === true || parsed === true);
        return { ...reg, ok, status: res.status, result: parsed?.result ?? ok, detail: parsed };
      } catch (err) {
        return { ...reg, ok: false, status: 0, result: false, error: err.message };
      }
    })
  );

  // 2. Basic Functions v3 checks (3/3 nodes)
  const basicFunctionsResults = await Promise.all(
    basicFunctionsNodes.map(async (node) => {
      try {
        const targetJwtUrl = credentialUrls?.complianceJwt || credentialUrls?.verifiablePresentationJwt;
        let jwtContent = null;
        if (targetJwtUrl) {
          const jRes = await fetchWithTimeout(targetJwtUrl, {}, 8000);
          if (jRes.ok) jwtContent = (await jRes.text()).trim();
        }
        if (jwtContent) {
          const isVp = targetJwtUrl && targetJwtUrl.toLowerCase().includes('presentation');
          const verifyPath = isVp ? '/api/jwt/signature-validation' : '/api/jwt/compliance-verification';
          const res = await fetchWithTimeout(`${node.endpoint}${verifyPath}`, {
            method: 'POST',
            headers: { 'Content-Type': isVp ? 'application/vp+jwt' : 'application/vc+jwt', 'Accept': 'application/json' },
            body: jwtContent
          }, 12000);
          const text = await res.text();
          let parsed = null;
          try { parsed = JSON.parse(text); } catch { parsed = { raw: text }; }
          const valid = (res.status === 200 || res.status === 201) && (parsed?.valid === true);
          return { ...node, ok: valid, valid: parsed?.valid ?? false, status: res.status, errors: parsed?.errors || [], detail: parsed };
        }
        // Fallback health ping if no JWT provided
        const ping = await fetchWithTimeout(`${node.endpoint}/api`, { method: 'GET' }, 5000);
        return { ...node, ok: ping.status < 500, valid: null, status: ping.status };
      } catch (err) {
        return { ...node, ok: false, valid: false, status: 0, error: err.message };
      }
    })
  );

  return {
    success: true,
    checkedAt: new Date().toISOString(),
    trustAnchorResults,
    basicFunctionsResults
  };
}

async function runRegistrySync() {
  const registryEndpoints = [
    'https://registry.lab.gaia-x.eu/v2',
    'https://registry.pfalzkom-gxdch.de/v2',
    'https://circularsolution.services/gxdch/registry/v2',
    'https://gx-registry.gxdch.dih.telekom.com/v2',
    'https://www.delta-dao.com/registry/v2'
  ];

  // Official validated Clearing Houses for Gaia-X Danube (v3 Compliance Dispatcher + v2 GXDCH compatible)
  const officialClearingHouses = [
    // --- Danube v3 (Compliance Dispatcher) ---
    {
      id: 'ch-circular-v3',
      name: 'Circular Solution Services (Danube v3 · Accredited)',
      legalName: 'Circular Solution Services',
      endpoint: 'https://circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
      registryEndpoint: 'https://circularsolution.services/gxdch/registry/v2',
      basicFunctionsEndpoint: 'https://circularsolution.services/gxdch/basic-functions/v3',
      apiVersion: 'Danube v3',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'Europe (Accredited)',
      status: 'Active',
      did: 'did:web:circularsolution.services:gxdch:compliance:v2',
      didUrl: 'https://circularsolution.services/gxdch/compliance/v2/did.json',
      isProduction: true,
      validatedResult: '201 Created · TRUSTED 3/3 Basic Functions v3'
    },
    {
      id: 'ch-cloudcarib-v3',
      name: 'CloudCarib / CDA (Danube v3 · Accredited)',
      legalName: 'CloudCarib / Caribbean Datacenter Association (CDA)',
      endpoint: 'https://gxdch-nas-dispatcher.cloudcarib.com/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
      registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
      apiVersion: 'Danube v3',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'International (Accredited)',
      status: 'Active',
      did: 'did:web:gxdch-nas-dispatcher.cloudcarib.com',
      didUrl: 'https://gxdch-nas-dispatcher.cloudcarib.com/.well-known/did.json',
      isProduction: true,
      validatedResult: '201 Created · gx:ParticipantComplianceCredential'
    },
    {
      id: 'ch-gaiax-lab-v3',
      name: 'Gaia-X Lab (Danube v3 · Official Staging)',
      legalName: 'Gaia-X European Association for Data and Cloud AISBL',
      endpoint: 'https://compliance-dispatcher.lab.gaia-x.eu/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE',
      registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
      basicFunctionsEndpoint: 'https://basic-functions.lab.gaia-x.eu/v3',
      apiVersion: 'Danube v3',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'Europe (Official Staging)',
      status: 'Active',
      did: 'did:web:compliance.lab.gaia-x.eu:v2',
      didUrl: 'https://compliance.lab.gaia-x.eu/v2/did.json',
      vatId: 'BE0762747721',
      isProduction: true,
      validatedResult: '201 Created · gx:ParticipantComplianceCredential'
    },
    // --- Official GXDCH v2 (Danube-compatible) ---
    {
      id: 'ch-pfalzkom-v2',
      name: 'Pfalzkom (GXDCH v2 · Germany · Accredited)',
      legalName: 'Pfalzkom GmbH',
      endpoint: 'https://compliance.pfalzkom-gxdch.de/v2/api/credential-offers/standard-compliance',
      registryEndpoint: 'https://registry.pfalzkom-gxdch.de/v2',
      basicFunctionsEndpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3',
      apiVersion: 'GXDCH v2 (Danube-compat)',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'Germany',
      status: 'Active',
      did: 'did:web:compliance.pfalzkom-gxdch.de:v2',
      didUrl: 'https://compliance.pfalzkom-gxdch.de/v2/did.json',
      isProduction: true,
      validatedResult: '201 Created · TRUSTED Basic Functions v3'
    },
    {
      id: 'ch-deltadao-v2',
      name: 'deltaDAO (GXDCH v2 · Germany · Accredited)',
      legalName: 'deltaDAO AG',
      endpoint: 'https://www.delta-dao.com/compliance/v2/api/credential-offers/standard-compliance',
      registryEndpoint: 'https://www.delta-dao.com/registry/v2',
      apiVersion: 'GXDCH v2 (Danube-compat)',
      credentialType: 'gx:LabelCredential (2.15.0 · CD4.0.0)',
      region: 'Germany',
      status: 'Active',
      did: 'did:web:www.delta-dao.com:compliance:v2',
      didUrl: 'https://www.delta-dao.com/compliance/v2/did.json',
      vatId: 'DE344775464',
      isProduction: true,
      validatedResult: '201 Created · TRUSTED Basic Functions v3'
    },
    {
      id: 'ch-tsystems-v2',
      name: 'T-Systems / Telekom (GXDCH v2 · Germany · Accredited)',
      legalName: 'T-Systems International GmbH',
      endpoint: 'https://gx-compliance.gxdch.dih.telekom.com/v2/api/credential-offers/standard-compliance',
      registryEndpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2',
      apiVersion: 'GXDCH v2 (Danube-compat)',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'Germany',
      status: 'Active',
      did: 'did:web:gx-compliance.gxdch.dih.telekom.com:v2',
      didUrl: 'https://gx-compliance.gxdch.dih.telekom.com/v2/did.json',
      isProduction: true,
      validatedResult: '201 Created · gx:ParticipantComplianceCredential'
    },
    {
      id: 'ch-cispe-v2',
      name: 'CISPE (GXDCH v2 · Belgium/France)',
      legalName: 'CISPE (Cloud Infrastructure Services Providers in Europe)',
      endpoint: 'https://compliance.cispe.gxdch.clouddataengine.io/v2/api/credential-offers/standard-compliance',
      registryEndpoint: 'https://registry.lab.gaia-x.eu/v2',
      apiVersion: 'GXDCH v2 (Danube-compat)',
      credentialType: 'gx:ParticipantComplianceCredential (2.16.0 · CD4.0.0)',
      region: 'Belgium / France',
      status: 'Active',
      did: 'did:web:compliance.cispe.gxdch.clouddataengine.io:v2',
      didUrl: 'https://compliance.cispe.gxdch.clouddataengine.io/v2/did.json',
      isProduction: true,
      validatedResult: '201 Created · TRUSTED'
    }
  ];

  // Official accredited Registration Notaries (v2 layer, compatible with Danube)
  const officialNotaries = [
    {
      id: 'notary-deltadao-v2',
      name: 'deltaDAO Registration Notary (v2 · Danube Validated)',
      legalName: 'deltaDAO AG',
      endpoint: 'https://www.delta-dao.com/notary/v2',
      region: 'Germany',
      status: 'Active',
      did: 'did:web:www.delta-dao.com:notary:v2',
      didUrl: 'https://www.delta-dao.com/notary/v2/did.json',
      isProduction: true
    },
    {
      id: 'notary-lab-v2',
      name: 'Gaia-X Lab Registration Notary (v2 Production)',
      legalName: 'Gaia-X European Association for Data and Cloud AISBL',
      endpoint: 'https://registrationnumber.notary.lab.gaia-x.eu/v2',
      region: 'Europe (Federated)',
      status: 'Active',
      did: 'did:web:registrationnumber.notary.lab.gaia-x.eu:v2',
      didUrl: 'https://registrationnumber.notary.lab.gaia-x.eu/v2/did.json',
      isProduction: true
    },
    {
      id: 'notary-pfalzkom-v2',
      name: 'Pfalzkom Registration Notary (v2)',
      legalName: 'Pfalzkom GmbH',
      endpoint: 'https://registrationnumber.notary.pfalzkom-gxdch.de/v2',
      region: 'Germany',
      status: 'Active',
      did: 'did:web:registrationnumber.notary.pfalzkom-gxdch.de:v2',
      didUrl: 'https://registrationnumber.notary.pfalzkom-gxdch.de/v2/did.json',
      isProduction: true
    }
  ];

  const basicFunctionsNodes = [
    { id: 'bf-lab-v3', name: 'Gaia-X Lab', endpoint: 'https://basic-functions.lab.gaia-x.eu/v3' },
    { id: 'bf-pfalzkom-v3', name: 'Pfalzkom', endpoint: 'https://basic-functions.pfalzkom-gxdch.de/v3' },
    { id: 'bf-circular-v3', name: 'Circular Solution Services', endpoint: 'https://circularsolution.services/gxdch/basic-functions/v3' }
  ];

  const trustAnchorRegistries = [
    { id: 'reg-lab-v2', name: 'Gaia-X Lab', endpoint: 'https://registry.lab.gaia-x.eu/v2' },
    { id: 'reg-pfalzkom-v2', name: 'Pfalzkom', endpoint: 'https://registry.pfalzkom-gxdch.de/v2' },
    { id: 'reg-circular-v2', name: 'Circular Solution Services', endpoint: 'https://circularsolution.services/gxdch/registry/v2' },
    { id: 'reg-tsystems-v2', name: 'T-Systems / Telekom', endpoint: 'https://gx-registry.gxdch.dih.telekom.com/v2' },
    { id: 'reg-deltadao-v2', name: 'deltaDAO', endpoint: 'https://www.delta-dao.com/registry/v2' }
  ];

  let liveRegistryConnected = false;
  let activeRegistryUrl = 'https://registry.lab.gaia-x.eu/v2';

  for (const regUrl of registryEndpoints) {
    try {
      const ping = await fetchWithTimeout(`${regUrl}/trustAnchors/chainFiles/clearing-house`, { method: 'HEAD' }, 2500);
      if (ping.status === 200 || ping.status === 404 || ping.status === 405) {
        liveRegistryConnected = true;
        activeRegistryUrl = regUrl;
        break;
      }
    } catch (e) {
      // Continue to next candidate registry
    }
  }

  return {
    success: true,
    liveRegistryConnected,
    registryEndpoint: activeRegistryUrl,
    specVersion: 'Danube (v3 Compliance Dispatcher + v2 GXDCH · CD4.0.0)',
    syncedAt: new Date().toISOString(),
    clearingHouses: officialClearingHouses,
    notaries: officialNotaries,
    basicFunctionsNodes,
    trustAnchorRegistries
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), ftpTestPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
})



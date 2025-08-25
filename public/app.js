let socket;
let canvas, ctx;
let isDrawing = false;
let currentTool = 'pen';
let startX, startY;
let currentColor = '#000000';
let brushSize = 2;
let currentUsername = null; // track joined username

// Initialize app
document.addEventListener('DOMContentLoaded', function() {
    canvas = document.getElementById('whiteboard');
    ctx = canvas.getContext('2d');
    resizeCanvas();
    
    socket = io();
    setupSocketListeners();
    setupCanvasListeners();
    setupChatControls();
    
    window.addEventListener('resize', resizeCanvas);
});

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight - 80;
}

// Lobby functions
async function createLobby() {
    const name = document.getElementById('create-name').value;
    const password = document.getElementById('create-password').value;
    
    if (!name || !password) {
        showMessage('Please fill all fields', 'error');
        return;
    }
    
    const response = await fetch('/api/create-lobby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, password })
    });
    
    const result = await response.json();
    if (result.success) {
        showMessage('Lobby created successfully!', 'success');
        document.getElementById('join-name').value = name;
        document.getElementById('join-password').value = password;
    } else {
        showMessage(result.message, 'error');
    }
}

async function joinLobby() {
    const name = document.getElementById('join-name').value;
    const password = document.getElementById('join-password').value;
    const username = document.getElementById('username').value;
    
    if (!name || !password || !username) {
        showMessage('Please fill all fields', 'error');
        return;
    }
    
    const response = await fetch('/api/join-lobby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, password })
    });
    
    const result = await response.json();
    if (result.success) {
        currentUsername = username; // set global username
        // Display lobby name
        document.getElementById('lobby-name-display').textContent = `Lobby: ${name}`;
        
        socket.emit('join-room', { lobbyName: name, username });
        switchToWhiteboard();
    } else {
        showMessage(result.message, 'error');
    }
}

function showMessage(text, type) {
    const messageEl = document.getElementById('message');
    messageEl.textContent = text;
    messageEl.className = `message ${type}`;
}

function switchToWhiteboard() {
    document.getElementById('lobby-screen').classList.remove('active');
    document.getElementById('whiteboard-screen').classList.add('active');
    // ensure chat is closed by default when switching screens
    const cp = document.getElementById('chat-panel');
    if (cp) { cp.classList.remove('open'); cp.setAttribute('aria-hidden', 'true'); }
}

// Drawing functions
function selectTool(tool) {
    currentTool = tool;
    document.querySelectorAll('.tool').forEach(t => t.classList.remove('active'));
    document.getElementById(tool + '-tool').classList.add('active');
    
    // Update cursor style
    if (tool === 'eraser') {
        canvas.className = 'eraser-cursor';
    } else {
        canvas.className = '';
    }
}

function setupCanvasListeners() {
    canvas.addEventListener('mousedown', startDrawing);
    canvas.addEventListener('mousemove', draw);
    canvas.addEventListener('mouseup', stopDrawing);
    canvas.addEventListener('mousemove', handleCursorMove);
    
    document.getElementById('color-picker').addEventListener('change', (e) => {
        currentColor = e.target.value;
    });
    
    document.getElementById('brush-size').addEventListener('input', (e) => {
        brushSize = e.target.value;
    });
}

function startDrawing(e) {
    isDrawing = true;
    const rect = canvas.getBoundingClientRect();
    startX = e.clientX - rect.left;
    startY = e.clientY - rect.top;
    
    if (currentTool === 'pen' || currentTool === 'eraser') {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
    }
}

function draw(e) {
    if (!isDrawing) return;
    
    const rect = canvas.getBoundingClientRect();
    const currentX = e.clientX - rect.left;
    const currentY = e.clientY - rect.top;
    
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    
    if (currentTool === 'pen') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = currentColor;
        ctx.lineTo(currentX, currentY);
        ctx.stroke();
        
        socket.emit('drawing', {
            tool: 'pen',
            x0: startX, y0: startY,
            x1: currentX, y1: currentY,
            color: currentColor,
            size: brushSize
        });
        
        startX = currentX;
        startY = currentY;
    } else if (currentTool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.lineWidth = brushSize * 2;
        ctx.lineTo(currentX, currentY);
        ctx.stroke();
        
        socket.emit('drawing', {
            tool: 'eraser',
            x0: startX, y0: startY,
            x1: currentX, y1: currentY,
            color: currentColor,
            size: brushSize * 2
        });
        
        startX = currentX;
        startY = currentY;
    }
}

function stopDrawing(e) {
    if (!isDrawing) return;
    isDrawing = false;
    
    const rect = canvas.getBoundingClientRect();
    const endX = e.clientX - rect.left;
    const endY = e.clientY - rect.top;
    
    if (currentTool !== 'pen' && currentTool !== 'eraser') {
        // Ensure we draw locally with currentTool and emit that tool
        ctx.globalCompositeOperation = 'source-over';
        drawShape(startX, startY, endX, endY, currentColor, brushSize, currentTool);
        
        socket.emit('drawing', {
            tool: currentTool,
            x0: startX, y0: startY,
            x1: endX, y1: endY,
            color: currentColor,
            size: brushSize
        });
    }
}

function drawShape(x0, y0, x1, y1, color = currentColor, size = brushSize, tool = 'rectangle') {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    
    switch (tool) {
        case 'line':
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            break;
        case 'rectangle':
            ctx.rect(x0, y0, x1 - x0, y1 - y0);
            break;
        case 'circle':
            const radius = Math.sqrt(Math.pow(x1 - x0, 2) + Math.pow(y1 - y0, 2));
            ctx.arc(x0, y0, radius, 0, 2 * Math.PI);
            break;
        default:
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
    }
    ctx.stroke();
}

function clearCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Emit clear event to server
    socket.emit('clear-canvas');
}

function handleCursorMove(e) {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    socket.emit('cursor-move', { x, y });
}

// chat helpers
function appendChatMessage(msg) {
    const container = document.getElementById('chat-messages');
    const el = document.createElement('div');
    el.className = 'chat-message' + (msg.username === currentUsername ? ' me' : '');
    const meta = document.createElement('div');
    meta.className = 'meta';
    const time = new Date(msg.time).toLocaleTimeString();
    meta.textContent = `${msg.username} • ${time}`;
    const text = document.createElement('div');
    text.textContent = msg.text;
    el.appendChild(meta);
    el.appendChild(text);
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
}

function setupChatControls() {
    const input = document.getElementById('chat-text');
    const btn = document.getElementById('chat-send');
    if (btn) btn.addEventListener('click', sendChat);
    if (input) input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') sendChat();
    });
}

function toggleChat() {
    const panel = document.getElementById('chat-panel');
    if (!panel) return;
    const isOpen = panel.classList.toggle('open');
    panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    if (isOpen) {
        const input = document.getElementById('chat-text');
        if (input) input.focus();
    }
}

function sendChat() {
    const input = document.getElementById('chat-text');
    const text = input.value.trim();
    if (!text || !currentUsername) return;
    
    const msg = { username: currentUsername, text, time: Date.now() };
    socket.emit('chat-message', msg);
    input.value = '';
}

// Socket listeners
function setupSocketListeners() {
    socket.on('drawing', (data) => {
        // For every incoming drawing, start a fresh path and render exactly what was sent
        if (data.tool === 'pen') {
            ctx.beginPath();
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = data.color;
            ctx.lineWidth = data.size;
            ctx.lineCap = 'round';
            ctx.moveTo(data.x0, data.y0);
            ctx.lineTo(data.x1, data.y1);
            ctx.stroke();
        } else if (data.tool === 'eraser') {
            ctx.beginPath();
            ctx.globalCompositeOperation = 'destination-out';
            ctx.lineWidth = data.size;
            ctx.lineCap = 'round';
            ctx.moveTo(data.x0, data.y0);
            ctx.lineTo(data.x1, data.y1);
            ctx.stroke();
            // reset composite mode after erasing
            ctx.globalCompositeOperation = 'source-over';
        } else {
            // draw shapes using the tool specified in the data
            ctx.beginPath();
            drawShape(data.x0, data.y0, data.x1, data.y1, data.color, data.size, data.tool);
        }
    });
    
    socket.on('load-drawings', (drawings) => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawings.forEach(data => {
            if (data.tool === 'pen') {
                ctx.beginPath();
                ctx.globalCompositeOperation = 'source-over';
                ctx.strokeStyle = data.color;
                ctx.lineWidth = data.size;
                ctx.lineCap = 'round';
                ctx.moveTo(data.x0, data.y0);
                ctx.lineTo(data.x1, data.y1);
                ctx.stroke();
            } else if (data.tool === 'eraser') {
                ctx.beginPath();
                ctx.globalCompositeOperation = 'destination-out';
                ctx.lineWidth = data.size;
                ctx.lineCap = 'round';
                ctx.moveTo(data.x0, data.y0);
                ctx.lineTo(data.x1, data.y1);
                ctx.stroke();
                ctx.globalCompositeOperation = 'source-over';
            } else {
                ctx.beginPath();
                drawShape(data.x0, data.y0, data.x1, data.y1, data.color, data.size, data.tool);
            }
        });
    });
    
    socket.on('user-list', (data) => {
        const userList = document.getElementById('user-list');
        const userCount = document.getElementById('user-count');
        
        userList.innerHTML = '';
        userCount.textContent = data.totalUsers;
        
        data.users.forEach(user => {
            const li = document.createElement('li');
            if (user === currentUsername) {
                li.className = 'current-user';
                li.innerHTML = `${user} <span class="user-indicator">(me)</span>`;
            } else {
                li.textContent = user;
            }
            userList.appendChild(li);
        });
    });

    socket.on('canvas-cleared', () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    });

    socket.on('cursor-move', (data) => {
        showCursor(data.username, data.x, data.y);
    });

    socket.on('chat-message', (msg) => {
        appendChatMessage(msg);
    });

    socket.on('load-messages', (msgs) => {
        const container = document.getElementById('chat-messages');
        container.innerHTML = '';
        msgs.forEach(m => appendChatMessage(m));
    });
}

function showCursor(username, x, y) {
    const cursorsContainer = document.getElementById('cursors');
    let cursor = document.getElementById(`cursor-${username}`);
    
    if (!cursor) {
        cursor = document.createElement('div');
        cursor.id = `cursor-${username}`;
        cursor.className = 'cursor';
        cursor.textContent = username;
        cursorsContainer.appendChild(cursor);
    }
    
    const rect = canvas.getBoundingClientRect();
    cursor.style.left = (rect.left + x) + 'px';
    cursor.style.top = (rect.top + y) + 'px';
    
    // Remove cursor after 3 seconds of inactivity
    clearTimeout(cursor.timeout);
    cursor.timeout = setTimeout(() => {
        cursor.remove();
    }, 3000);
}

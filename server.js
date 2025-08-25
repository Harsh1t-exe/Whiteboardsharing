const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

app.use(express.static('public'));
app.use(express.json());

// In-memory storage (in production, use a database)
let lobbies = {};
let drawings = {};
let messages = {}; // per-lobby chat messages

// Load data on startup
const dataFile = 'data.json';
if (fs.existsSync(dataFile)) {
    const data = JSON.parse(fs.readFileSync(dataFile));
    lobbies = data.lobbies || {};
    drawings = data.drawings || {};
    messages = data.messages || {};
}

// Save data
function saveData() {
    fs.writeFileSync(dataFile, JSON.stringify({ lobbies, drawings, messages }));
}

// API Routes
app.post('/api/create-lobby', (req, res) => {
    const { name, password } = req.body;
    if (lobbies[name]) {
        return res.json({ success: false, message: 'Lobby already exists' });
    }
    lobbies[name] = { password, users: [] };
    drawings[name] = [];
    messages[name] = []; // initialize messages array
    saveData();
    res.json({ success: true });
});

app.post('/api/join-lobby', (req, res) => {
    const { name, password } = req.body;
    const lobby = lobbies[name];
    if (!lobby) {
        return res.json({ success: false, message: 'Lobby not found' });
    }
    if (lobby.password !== password) {
        return res.json({ success: false, message: 'Wrong password' });
    }
    res.json({ success: true });
});

// Add a map to track how many sockets each username has per lobby
// Structure: { [lobbyName]: { [username]: count } }
const lobbyUserSockets = {};

// Add this function for data cleanup
function cleanupOldData() {
    const ONE_WEEK = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds
    const now = Date.now();
    
    // Clean up lobbies with no activity for a week
    Object.keys(lobbies).forEach(lobbyName => {
        // If lobby has no users and hasn't been accessed in a week, remove it
        if (lobbies[lobbyName].users.length === 0 && 
            lobbies[lobbyName].lastAccess && 
            now - lobbies[lobbyName].lastAccess > ONE_WEEK) {
            
            console.log(`Cleaning up inactive lobby: ${lobbyName}`);
            delete lobbies[lobbyName];
            delete drawings[lobbyName];
            delete messages[lobbyName];
        }
    });
    
    // Save cleaned data
    saveData();
}

// Run cleanup once a day
setInterval(cleanupOldData, 24 * 60 * 60 * 1000);

// Socket.IO handling
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('join-room', (data) => {
        const { lobbyName, username } = data;
        socket.join(lobbyName);
        socket.lobbyName = lobbyName;
        socket.username = username;

        // Ensure lobby exists
        if (!lobbies[lobbyName]) {
            lobbies[lobbyName] = { password: '', users: [] };
            drawings[lobbyName] = drawings[lobbyName] || [];
            messages[lobbyName] = messages[lobbyName] || [];
        }

        // Track socket count for this user in this lobby
        lobbyUserSockets[lobbyName] = lobbyUserSockets[lobbyName] || {};
        lobbyUserSockets[lobbyName][username] = (lobbyUserSockets[lobbyName][username] || 0) + 1;

        // Derive active users list from the map (connected users only)
        lobbies[lobbyName].users = Object.keys(lobbyUserSockets[lobbyName]);

        // Update last access time
        if (lobbies[lobbyName]) {
            lobbies[lobbyName].lastAccess = Date.now();
        }
        
        // Send existing drawings
        socket.emit('load-drawings', drawings[lobbyName] || []);

        // Send existing chat messages for this lobby
        socket.emit('load-messages', messages[lobbyName] || []);
        
        // Broadcast updated active user list to the room
        io.to(lobbyName).emit('user-list', {
            users: lobbies[lobbyName].users,
            totalUsers: lobbies[lobbyName].users.length
        });
    });

    socket.on('drawing', (data) => {
        if (socket.lobbyName) {
            // Save drawing
            if (!drawings[socket.lobbyName]) drawings[socket.lobbyName] = [];
            drawings[socket.lobbyName].push(data);
            saveData();

            // Broadcast to OTHER users in room (not sender) to avoid duplicates/conflicts
            socket.to(socket.lobbyName).emit('drawing', data);
        }
    });

    socket.on('cursor-move', (data) => {
        if (socket.lobbyName) {
            socket.to(socket.lobbyName).emit('cursor-move', {
                ...data,
                username: socket.username
            });
        }
    });

    socket.on('clear-canvas', () => {
        if (socket.lobbyName) {
            // Clear drawings for this lobby
            drawings[socket.lobbyName] = [];
            saveData();

            // Broadcast clear event to all users in room
            io.to(socket.lobbyName).emit('canvas-cleared');
        }
    });

    // handle incoming chat messages
    socket.on('chat-message', (msg) => {
        if (!socket.lobbyName) return;
        if (!messages[socket.lobbyName]) messages[socket.lobbyName] = [];
        messages[socket.lobbyName].push(msg);
        saveData();
        // broadcast to the whole lobby (including sender)
        io.to(socket.lobbyName).emit('chat-message', msg);
    });

    socket.on('disconnect', () => {
        if (socket.lobbyName && socket.username && lobbies[socket.lobbyName]) {
            const lobbyName = socket.lobbyName;
            const username = socket.username;
            // Decrement socket-count for this user in this lobby
            if (lobbyUserSockets[lobbyName] && lobbyUserSockets[lobbyName][username]) {
                lobbyUserSockets[lobbyName][username] -= 1;
                if (lobbyUserSockets[lobbyName][username] <= 0) {
                    delete lobbyUserSockets[lobbyName][username];
                }
            }
            // Update active users list from the map
            lobbies[lobbyName].users = Object.keys(lobbyUserSockets[lobbyName] || {});

            io.to(lobbyName).emit('user-list', {
                users: lobbies[lobbyName].users,
                totalUsers: lobbies[lobbyName].users.length
            });
        }
        console.log('User disconnected:', socket.id);
    });







});   

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

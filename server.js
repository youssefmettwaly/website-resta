const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname, { extensions: ['html'] }));

// SQLite setup
const sqlitePath = path.join(__dirname, 'data.db');
const db = new sqlite3.Database(sqlitePath);
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    createdAt TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS restaurant_reservations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    guests INTEGER NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    offer TEXT,
    status TEXT NOT NULL,
    createdAt TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS room_reservations (
    id TEXT PRIMARY KEY,
    checkIn TEXT NOT NULL,
    checkOut TEXT NOT NULL,
    roomType TEXT NOT NULL,
    guests INTEGER NOT NULL,
    paymentMethod TEXT NOT NULL,
    fullName TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    comments TEXT,
    total REAL NOT NULL,
    status TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    paymentDetails TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS room_types (
    name TEXT PRIMARY KEY,
    isAvailable INTEGER NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS room_data (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    totalRooms INTEGER NOT NULL,
    occupiedRooms INTEGER NOT NULL,
    availableRooms INTEGER NOT NULL,
    roomTypes TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS rooms_status (
    floor INTEGER PRIMARY KEY,
    rooms TEXT NOT NULL
  )`);

  // Seed room_types if empty
  db.get(`SELECT COUNT(*) as c FROM room_types`, [], (err, row) => {
    if (!err && row && row.c === 0) {
      const stmt = db.prepare(`INSERT INTO room_types (name, isAvailable) VALUES (?, ?)`);
      ['Standard Room', 'Sea View Room', 'Junior Suite', 'Suite'].forEach(n => stmt.run(n, 1));
      stmt.finalize();
    }
  });

  // Seed room_data if empty
  db.get(`SELECT COUNT(*) as c FROM room_data`, [], (err, row) => {
    if (!err && row && row.c === 0) {
      const defaultRoomData = {
        totalRooms: 110,
        occupiedRooms: 0,
        availableRooms: 110,
        roomTypes: {
          'Standard Room': { reserved: 0, max: 70 },
          'Sea View Room': { reserved: 0, max: 30 },
          'Junior Suite': { reserved: 0, max: 5 },
          'Suite': { reserved: 0, max: 5 }
        }
      };
      db.run(
        `INSERT INTO room_data (totalRooms, occupiedRooms, availableRooms, roomTypes) VALUES (?, ?, ?, ?)`,
        [
          defaultRoomData.totalRooms,
          defaultRoomData.occupiedRooms,
          defaultRoomData.availableRooms,
          JSON.stringify(defaultRoomData.roomTypes)
        ]
      );
    }
  });

  // Seed rooms_status if empty
  db.get(`SELECT COUNT(*) as c FROM rooms_status`, [], (err, row) => {
    if (!err && row && row.c === 0) {
      const roomsConfig = {
        1: [
          ...Array.from({ length: 43 }, (_, i) => ({
            number: 101 + i,
            type: (101 + i) === 123 ? 'Junior Suite' : 'Standard Room',
            status: 'Available'
          })).filter(room => room.number !== 123),
          { number: 123, type: 'Junior Suite', status: 'Available' }
        ],
        2: [
          ...Array.from({ length: 38 }, (_, i) => ({
            number: 201 + i,
            type: (201 + i) === 223 ? 'Junior Suite' : (201 + i) >= 239 ? 'Suite' : 'Standard Room',
            status: 'Available'
          })),
        ],
        3: [
          ...Array.from({ length: 17 }, (_, i) => ({
            number: 301 + i,
            type: 'Standard Room',
            status: 'Available'
          })),
          ...Array.from({ length: 8 }, (_, i) => ({
            number: 324 + i,
            type: 'Standard Room',
            status: 'Available'
          })),
          { number: 323, type: 'Junior Suite', status: 'Available' },
          { number: 344, type: 'Suite', status: 'Available' },
          { number: 355, type: 'Suite', status: 'Available' },
          { number: 366, type: 'Suite', status: 'Available' },
          { number: 377, type: 'Suite', status: 'Available' },
          { number: 388, type: 'Suite', status: 'Available' },
          { number: 399, type: 'Standard Room', status: 'Available' }
        ]
      };
      const stmt = db.prepare(`INSERT INTO rooms_status (floor, rooms) VALUES (?, ?)`);
      Object.keys(roomsConfig).forEach(floor => {
        stmt.run(floor, JSON.stringify(roomsConfig[floor]));
      });
      stmt.finalize();
    }
  });

  // Ensure paymentDetails column exists
  db.run(`ALTER TABLE room_reservations ADD COLUMN paymentDetails TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.error('Error adding paymentDetails column:', err);
    }
  });
});

// Migrate legacy JSON data
function migrateLegacyJson() {
  const legacyDir = path.join(__dirname, 'data');
  try {
    db.get(`SELECT COUNT(*) as c FROM room_reservations`, [], (err, row) => {
      if (err || !row || row.c > 0) return;
      const file = path.join(legacyDir, 'room_reservations.json');
      if (fs.existsSync(file)) {
        const items = JSON.parse(fs.readFileSync(file, 'utf-8'));
        const stmt = db.prepare(`INSERT INTO room_reservations (id, checkIn, checkOut, roomType, guests, paymentMethod, fullName, email, phone, comments, total, status, createdAt, paymentDetails) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        items.forEach(x => {
          const id = x.id || uuidv4();
          const checkIn = x.checkIn || x.checkInDate;
          const checkOut = x.checkOut || x.checkOutDate;
          const roomType = x.roomType;
          const guests = x.guests || x.guestCount || 1;
          const paymentMethod = x.paymentMethod || 'visa';
          const fullName = x.fullName || '';
          const email = x.email || '';
          const phone = x.phone || '';
          const comments = x.comments || null;
          const total = Number(x.total || x.totalAmount || 0);
          const status = x.status || 'Pending';
          const createdAt = x.createdAt || new Date().toISOString();
          const paymentDetails = x.paymentDetails ? JSON.stringify(x.paymentDetails) : null;
          if (checkIn && checkOut && roomType) {
            stmt.run(id, checkIn, checkOut, roomType, guests, paymentMethod, fullName, email, phone, comments, total, status, createdAt, paymentDetails);
          }
        });
        stmt.finalize();
      }
    });
  } catch (_) {}
}
migrateLegacyJson();

// Validation functions
function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isPhone(value) {
  return /^[+\d][\d\s().-]{6,}$/.test(value);
}

function isValidCardNumber(value) {
  return /^\d{14}$/.test(value);
}

function isValidExpiryDate(value) {
  return /^[0-1][0-9]\/[0-9]{2}$/.test(value);
}

function isValidCvv(value) {
  return /^\d{3}$/.test(value);
}

// Room data endpoints
app.get('/api/rooms', (req, res) => {
  db.get(`SELECT totalRooms, occupiedRooms, availableRooms, roomTypes FROM room_data`, [], (err, row) => {
    if (err) {
      console.error('Error fetching room data:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    if (!row) {
      const defaultRoomData = {
        totalRooms: 110,
        occupiedRooms: 0,
        availableRooms: 110,
        roomTypes: {
          'Standard Room': { reserved: 0, max: 70 },
          'Sea View Room': { reserved: 0, max: 30 },
          'Junior Suite': { reserved: 0, max: 5 },
          'Suite': { reserved: 0, max: 5 }
        }
      };
      return res.json(defaultRoomData);
    }
    res.json({
      totalRooms: row.totalRooms,
      occupiedRooms: row.occupiedRooms,
      availableRooms: row.availableRooms,
      roomTypes: JSON.parse(row.roomTypes)
    });
  });
});

app.patch('/api/rooms', (req, res) => {
  const { totalRooms, occupiedRooms, availableRooms, roomTypes } = req.body || {};
  const errors = {};
  if (totalRooms !== undefined && (!Number.isInteger(totalRooms) || totalRooms < 0)) {
    errors.totalRooms = 'Total rooms must be a non-negative integer.';
  }
  if (occupiedRooms !== undefined && (!Number.isInteger(occupiedRooms) || occupiedRooms < 0)) {
    errors.occupiedRooms = 'Occupied rooms must be a non-negative integer.';
  }
  if (availableRooms !== undefined && (!Number.isInteger(availableRooms) || availableRooms < 0)) {
    errors.availableRooms = 'Available rooms must be a non-negative integer.';
  }
  if (roomTypes !== undefined && typeof roomTypes !== 'object') {
    errors.roomTypes = 'Room types must be an object.';
  }
  if (Object.keys(errors).length) {
    return res.status(400).json({ errors });
  }

  const fields = [];
  const values = [];
  if (totalRooms !== undefined) {
    fields.push('totalRooms = ?');
    values.push(totalRooms);
  }
  if (occupiedRooms !== undefined) {
    fields.push('occupiedRooms = ?');
    values.push(occupiedRooms);
  }
  if (availableRooms !== undefined) {
    fields.push('availableRooms = ?');
    values.push(availableRooms);
  }
  if (roomTypes !== undefined) {
    fields.push('roomTypes = ?');
    values.push(JSON.stringify(roomTypes));
  }

  if (fields.length === 0) {
    return res.status(400).json({ error: 'No fields provided to update.' });
  }

  const query = `UPDATE room_data SET ${fields.join(', ')}`;
  db.run(query, values, function(err) {
    if (err) {
      console.error('Error updating room data:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    if (this.changes === 0) {
      // Insert if no rows were updated
      db.run(
        `INSERT INTO room_data (totalRooms, occupiedRooms, availableRooms, roomTypes) VALUES (?, ?, ?, ?)`,
        [totalRooms || 110, occupiedRooms || 0, availableRooms || 110, JSON.stringify(roomTypes || {
          'Standard Room': { reserved: 0, max: 70 },
          'Sea View Room': { reserved: 0, max: 30 },
          'Junior Suite': { reserved: 0, max: 5 },
          'Suite': { reserved: 0, max: 5 }
        })],
        function(err) {
          if (err) {
            console.error('Error inserting room data:', err);
            return res.status(500).json({ error: 'DB error' });
          }
          res.json({ ok: true, message: 'Room data inserted' });
        }
      );
    } else {
      res.json({ ok: true, message: 'Room data updated' });
    }
  });
});

// Rooms status endpoints
app.get('/api/rooms/status', (req, res) => {
  db.all(`SELECT floor, rooms FROM rooms_status`, [], (err, rows) => {
    if (err) {
      console.error('Error fetching rooms status:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    const status = {};
    rows.forEach(row => {
      status[row.floor] = JSON.parse(row.rooms);
    });
    res.json(status);
  });
});

app.patch('/api/rooms/status', (req, res) => {
  const status = req.body || {};
  if (Object.keys(status).length === 0) {
    return res.status(400).json({ error: 'No status data provided.' });
  }

  const stmt = db.prepare(`INSERT OR REPLACE INTO rooms_status (floor, rooms) VALUES (?, ?)`);
  Object.keys(status).forEach(floor => {
    stmt.run(floor, JSON.stringify(status[floor]));
  });
  stmt.finalize(err => {
    if (err) {
      console.error('Error updating rooms status:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    res.json({ ok: true, message: 'Rooms status updated' });
  });
});

// Room types availability endpoints
app.get('/api/room-types/availability', (req, res) => {
  db.all(`SELECT name, isAvailable FROM room_types`, [], (err, rows) => {
    if (err) {
      console.error('Error fetching room types availability:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    const map = {};
    rows.forEach(r => { map[r.name] = !!r.isAvailable; });
    res.json(map);
  });
});

app.patch('/api/room-types/availability', (req, res) => {
  const availability = req.body || {};
  if (Object.keys(availability).length === 0) {
    return res.status(400).json({ error: 'No availability data provided.' });
  }

  const stmt = db.prepare(`INSERT OR REPLACE INTO room_types (name, isAvailable) VALUES (?, ?)`);
  Object.keys(availability).forEach(name => {
    stmt.run(name, availability[name] ? 1 : 0);
  });
  stmt.finalize(err => {
    if (err) {
      console.error('Error updating room types availability:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    res.json({ ok: true, message: 'Room types availability updated' });
  });
});

// Room reservation endpoint
app.post('/api/rooms/reservations', (req, res) => {
  const {
    checkIn,
    checkOut,
    roomType,
    guests,
    paymentMethod,
    fullName,
    email,
    phone,
    comments,
    total,
    paymentDetails
  } = req.body || {};
  const errors = {};
  if (!checkIn || isNaN(Date.parse(checkIn))) errors.checkIn = 'Valid check-in date required.';
  if (!checkOut || isNaN(Date.parse(checkOut))) errors.checkOut = 'Valid check-out date required.';
  if (!roomType) errors.roomType = 'Room type required.';
  const guestsNum = parseInt(guests, 10);
  if (!guestsNum || guestsNum < 1) errors.guests = 'Guests must be at least 1.';
  if (!paymentMethod) errors.paymentMethod = 'Payment method required.';
  if (!fullName || fullName.trim().length < 2) errors.fullName = 'Full name required (min 2 chars).';
  if (!email || !isEmail(email)) errors.email = 'Valid email required.';
  if (!phone || !isPhone(phone)) errors.phone = 'Valid phone required.';
  if (checkIn && checkOut) {
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    if (!(d2 > d1)) errors.dates = 'Check-out must be after check-in.';
  }
  const totalNum = Number(total);
  if (Number.isNaN(totalNum) || totalNum < 0) errors.total = 'Total amount must be a number.';
  if (paymentMethod === 'visa') {
    if (!paymentDetails || typeof paymentDetails !== 'object') {
      errors.paymentDetails = 'Payment details required for Visa payment.';
    } else {
      if (!paymentDetails.cardNumber || !isValidCardNumber(paymentDetails.cardNumber)) {
        errors.cardNumber = 'Valid 14-digit card number required.';
      }
      if (!paymentDetails.expiryDate || !isValidExpiryDate(paymentDetails.expiryDate)) {
        errors.expiryDate = 'Valid expiry date (MM/YY) required.';
      }
      if (!paymentDetails.cvv || !isValidCvv(paymentDetails.cvv)) {
        errors.cvv = 'Valid 3-digit CVV required.';
      }
    }
  }
  if (Object.keys(errors).length) return res.status(400).json({ errors });

  const created = {
    id: uuidv4(),
    checkIn,
    checkOut,
    roomType,
    guests: guestsNum,
    paymentMethod,
    fullName: fullName.trim(),
    email: email.trim(),
    phone: phone.trim(),
    comments: comments?.trim() || null,
    total: totalNum,
    createdAt: new Date().toISOString(),
    status: 'Pending',
    paymentDetails: paymentDetails ? JSON.stringify(paymentDetails) : null
  };
  db.run(
    `INSERT INTO room_reservations (id, checkIn, checkOut, roomType, guests, paymentMethod, fullName, email, phone, comments, total, status, createdAt, paymentDetails) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [created.id, created.checkIn, created.checkOut, created.roomType, created.guests, created.paymentMethod, created.fullName, created.email, created.phone, created.comments, created.total, created.status, created.createdAt, created.paymentDetails],
    function(err) {
      if (err) {
        console.error('DB error:', err);
        return res.status(500).json({ error: 'DB error' });
      }
      res.json({ ok: true, id: created.id });
    }
  );
});

// Admin endpoints
app.get('/api/admin/contacts', (req, res) => {
  db.all(`SELECT * FROM contacts ORDER BY datetime(createdAt) DESC`, [], (err, rows) => {
    if (err) {
      console.error('Error fetching contacts:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    res.json(rows);
  });
});

app.get('/api/admin/restaurant-reservations', (req, res) => {
  db.all(`SELECT * FROM restaurant_reservations ORDER BY datetime(createdAt) DESC`, [], (err, rows) => {
    if (err) {
      console.error('Error fetching restaurant reservations:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    res.json(rows);
  });
});

app.get('/api/admin/room-reservations', (req, res) => {
  db.all(`SELECT *, json(paymentDetails) as paymentDetails FROM room_reservations ORDER BY datetime(createdAt) DESC`, [], (err, rows) => {
    if (err) {
      console.error('Error fetching room reservations:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    res.json(rows.map(row => ({
      ...row,
      paymentDetails: row.paymentDetails ? JSON.parse(row.paymentDetails) : null
    })));
  });
});

app.get('/api/admin/room-reservations/:id', (req, res) => {
  db.get(`SELECT *, json(paymentDetails) as paymentDetails FROM room_reservations WHERE id = ?`, [req.params.id], (err, row) => {
    if (err) {
      console.error('Error fetching room reservation:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json({
      ...row,
      paymentDetails: row.paymentDetails ? JSON.parse(row.paymentDetails) : null
    });
  });
});

app.patch('/api/admin/room-reservations/:id', async (req, res) => {
  const {
    checkIn,
    checkOut,
    roomType,
    guests,
    paymentMethod,
    fullName,
    email,
    phone,
    comments,
    total,
    status,
    paymentDetails
  } = req.body || {};
  const errors = {};
  if (checkIn && isNaN(Date.parse(checkIn))) errors.checkIn = 'Valid check-in date required.';
  if (checkOut && isNaN(Date.parse(checkOut))) errors.checkOut = 'Valid check-out date required.';
  if (roomType && !['Standard Room', 'Sea View Room', 'Junior Suite', 'Suite'].includes(roomType)) {
    errors.roomType = 'Invalid room type.';
  }
  const guestsNum = parseInt(guests, 10);
  if (guests && (!guestsNum || guestsNum < 1)) errors.guests = 'Guests must be at least 1.';
  if (paymentMethod && !['visa', 'bank-transfer', 'instapay'].includes(paymentMethod)) {
    errors.paymentMethod = 'Invalid payment method.';
  }
  if (fullName && fullName.trim().length < 2) errors.fullName = 'Full name must be at least 2 characters.';
  if (email && !isEmail(email)) errors.email = 'Valid email required.';
  if (phone && !isPhone(phone)) errors.phone = 'Valid phone required.';
  if (checkIn && checkOut) {
    const d1 = new Date(checkIn);
    const d2 = new Date(checkOut);
    if (!(d2 > d1)) errors.dates = 'Check-out must be after check-in.';
  }
  const totalNum = Number(total);
  if (total && (Number.isNaN(totalNum) || totalNum < 0)) errors.total = 'Total amount must be a valid number.';
  if (status && !['Pending', 'Confirmed', 'Rejected'].includes(status)) {
    errors.status = 'Invalid status.';
  }
  if (paymentDetails && paymentMethod === 'visa') {
    if (typeof paymentDetails !== 'object') {
      errors.paymentDetails = 'Payment details must be an object.';
    } else {
      if (!paymentDetails.cardNumber || !isValidCardNumber(paymentDetails.cardNumber)) {
        errors.cardNumber = 'Valid 14-digit card number required.';
      }
      if (!paymentDetails.expiryDate || !isValidExpiryDate(paymentDetails.expiryDate)) {
        errors.expiryDate = 'Valid expiry date (MM/YY) required.';
      }
      if (!paymentDetails.cvv || !isValidCvv(paymentDetails.cvv)) {
        errors.cvv = 'Valid 3-digit CVV required.';
      }
    }
  }
  if (Object.keys(errors).length) return res.status(400).json({ errors });

  // Check current reservation status
  db.get(`SELECT status, roomType FROM room_reservations WHERE id = ?`, [req.params.id], (err, row) => {
    if (err) {
      console.error('Error fetching reservation:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    if (!row) return res.status(404).json({ error: 'Not found' });

    const fields = [];
    const values = [];
    if (checkIn) {
      fields.push('checkIn = ?');
      values.push(checkIn);
    }
    if (checkOut) {
      fields.push('checkOut = ?');
      values.push(checkOut);
    }
    if (roomType) {
      fields.push('roomType = ?');
      values.push(roomType);
    }
    if (guests) {
      fields.push('guests = ?');
      values.push(guestsNum);
    }
    if (paymentMethod) {
      fields.push('paymentMethod = ?');
      values.push(paymentMethod);
    }
    if (fullName) {
      fields.push('fullName = ?');
      values.push(fullName.trim());
    }
    if (email) {
      fields.push('email = ?');
      values.push(email.trim());
    }
    if (phone) {
      fields.push('phone = ?');
      values.push(phone.trim());
    }
    if (comments !== undefined) {
      fields.push('comments = ?');
      values.push(comments?.trim() || null);
    }
    if (total !== undefined) {
      fields.push('total = ?');
      values.push(totalNum);
    }
    if (status) {
      fields.push('status = ?');
      values.push(status);
    }
    if (paymentDetails !== undefined) {
      fields.push('paymentDetails = ?');
      values.push(paymentDetails ? JSON.stringify(paymentDetails) : null);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No fields provided to update.' });
    }

    // Update room_data if status or roomType changes
    db.get(`SELECT totalRooms, occupiedRooms, availableRooms, roomTypes FROM room_data`, [], (err, roomRow) => {
      if (err) {
        console.error('Error fetching room data:', err);
        return res.status(500).json({ error: 'DB error' });
      }
      let roomData = roomRow ? {
        totalRooms: roomRow.totalRooms,
        occupiedRooms: roomRow.occupiedRooms,
        availableRooms: roomRow.availableRooms,
        roomTypes: JSON.parse(roomRow.roomTypes)
      } : {
        totalRooms: 110,
        occupiedRooms: 0,
        availableRooms: 110,
        roomTypes: {
          'Standard Room': { reserved: 0, max: 70 },
          'Sea View Room': { reserved: 0, max: 30 },
          'Junior Suite': { reserved: 0, max: 5 },
          'Suite': { reserved: 0, max: 5 }
        }
      };

      const oldStatus = row.status;
      const oldRoomType = row.roomType;
      const newRoomType = roomType || oldRoomType;

      if (status && status !== oldStatus) {
        if (status === 'Confirmed' && oldStatus !== 'Confirmed') {
          roomData.occupiedRooms += 1;
          roomData.availableRooms = roomData.totalRooms - roomData.occupiedRooms;
          roomData.roomTypes[newRoomType].reserved += 1;
        } else if (oldStatus === 'Confirmed' && status !== 'Confirmed') {
          roomData.occupiedRooms = Math.max(0, roomData.occupiedRooms - 1);
          roomData.availableRooms = roomData.totalRooms - roomData.occupiedRooms;
          roomData.roomTypes[oldRoomType].reserved = Math.max(0, roomData.roomTypes[oldRoomType].reserved - 1);
        }
      }
      if (roomType && roomType !== oldRoomType && status === 'Confirmed') {
        roomData.roomTypes[oldRoomType].reserved = Math.max(0, roomData.roomTypes[oldRoomType].reserved - 1);
        roomData.roomTypes[newRoomType].reserved += 1;
      }

      db.run(
        `UPDATE room_data SET totalRooms = ?, occupiedRooms = ?, availableRooms = ?, roomTypes = ?`,
        [roomData.totalRooms, roomData.occupiedRooms, roomData.availableRooms, JSON.stringify(roomData.roomTypes)],
        (err) => {
          if (err) {
            console.error('Error updating room data:', err);
            return res.status(500).json({ error: 'DB error' });
          }

          values.push(req.params.id);
          const query = `UPDATE room_reservations SET ${fields.join(', ')} WHERE id = ?`;
          db.run(query, values, function(err) {
            if (err) {
              console.error('Error updating reservation:', err);
              return res.status(500).json({ error: 'DB error' });
            }
            if (this.changes === 0) return res.status(404).json({ error: 'Not found' });
            res.json({ ok: true, message: 'Reservation updated' });
          });
        }
      );
    });
  });
});

app.delete('/api/admin/room-reservations/:id', (req, res) => {
  db.get(`SELECT status, roomType FROM room_reservations WHERE id = ?`, [req.params.id], (err, row) => {
    if (err) {
      console.error('Error fetching reservation:', err);
      return res.status(500).json({ error: 'DB error' });
    }
    if (!row) return res.status(404).json({ error: 'Not found' });

    db.get(`SELECT totalRooms, occupiedRooms, availableRooms, roomTypes FROM room_data`, [], (err, roomRow) => {
      if (err) {
        console.error('Error fetching room data:', err);
        return res.status(500).json({ error: 'DB error' });
      }
      let roomData = roomRow ? {
        totalRooms: roomRow.totalRooms,
        occupiedRooms: roomRow.occupiedRooms,
        availableRooms: roomRow.availableRooms,
        roomTypes: JSON.parse(roomRow.roomTypes)
      } : {
        totalRooms: 110,
        occupiedRooms: 0,
        availableRooms: 110,
        roomTypes: {
          'Standard Room': { reserved: 0, max: 70 },
          'Sea View Room': { reserved: 0, max: 30 },
          'Junior Suite': { reserved: 0, max: 5 },
          'Suite': { reserved: 0, max: 5 }
        }
      };

      if (row.status === 'Confirmed') {
        roomData.occupiedRooms = Math.max(0, roomData.occupiedRooms - 1);
        roomData.availableRooms = roomData.totalRooms - roomData.occupiedRooms;
        roomData.roomTypes[row.roomType].reserved = Math.max(0, roomData.roomTypes[row.roomType].reserved - 1);
      }

      db.run(
        `UPDATE room_data SET totalRooms = ?, occupiedRooms = ?, availableRooms = ?, roomTypes = ?`,
        [roomData.totalRooms, roomData.occupiedRooms, roomData.availableRooms, JSON.stringify(roomData.roomTypes)],
        (err) => {
          if (err) {
            console.error('Error updating room data:', err);
            return res.status(500).json({ error: 'DB error' });
          }

          db.run(`DELETE FROM room_reservations WHERE id = ?`, [req.params.id], function(err) {
            if (err) {
              console.error('Error deleting reservation:', err);
              return res.status(500).json({ error: 'DB error' });
            }
            if (this.changes === 0) return res.status(404).json({ error: 'Not found' });
            res.json({ ok: true, message: 'Reservation deleted' });
          });
        }
      );
    });
  });
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
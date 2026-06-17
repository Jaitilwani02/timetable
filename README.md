# Personal Weekly Timetable & Task Scheduler

A premium, full-stack weekly timetable scheduler built for single-user use. It manages a recurring weekly schedule template (like a school or work timetable) that automatically generates daily occurrences. It tracks completion, detects overdue occurrences via a background cron worker, and sends email notifications containing token-authenticated action links to push, skip, or mark tasks done directly from your inbox.

Designed to be hosted easily on a local network (LAN) or a public virtual server (VPS) so you can receive and resolve overdue alerts directly on your phone.

---

## Technical Stack
- **Frontend**: Vite + React + FullCalendar + Lucide Icons + Custom CSS + installable PWA shell
- **Backend**: Node.js + Express (dynamic binding to `0.0.0.0`)
- **Database**: SQLite (persisted local file database, no separate server configuration required)
- **Scheduler**: Node-cron (checks for overdue occurrences and updates states every 1 minute)
- **Mail Transporter**: Nodemailer (Gmail SMTP integration)

---

## 🛠️ Step-by-Step Configuration

### 1. Generate a Gmail App Password
To allow the scheduler to send email alerts from your Gmail address, you must generate a secure **App Password** (your regular password will be rejected by Google's secure SMTP rules).

1. Go to your **Google Account Settings** (https://myaccount.google.com).
2. On the left sidebar, click **Security**.
3. Under *How you sign in to Google*, ensure **2-Step Verification** is turned **ON** (this is a prerequisite).
4. Click on **2-Step Verification** to open its options.
5. Scroll all the way to the bottom and click on **App passwords**.
6. Enter a name for the app (e.g., `Timetable App`) and click **Create**.
7. Google will show you a **16-character code** (e.g., `abcd efgh ijkl mnop`). **Copy this code** immediately. You will save it in your `.env` file.

---

### 2. Configure Environment Variables
Create a `.env` file inside the `backend/` directory:

1. Copy the template from `backend/.env.example` to `backend/.env`:
   ```bash
   cp backend/.env.example backend/.env
   ```
2. Open `backend/.env` and fill in the details:
   - `PORT`: Set the port (default is `5000`).
   - `GMAIL_USER`: Your Gmail address (e.g., `yourname@gmail.com`).
   - `GMAIL_APP_PASS`: The 16-character App Password code you generated (remove spaces or keep them, Nodemailer handles both).
   - `EMAIL_TO`: The address where you want to receive alerts (e.g., your own Gmail or another active email).
   - `BASE_URL`: The accessible address of the backend.
     - **For local-only use**: `http://localhost:5000`
     - **For LAN hosting (access from phone)**: Replace `localhost` with your computer's local IP address (e.g., `http://192.168.1.50:5000`). To find your local IP, run `ipconfig` in CMD/PowerShell (on Windows) or `ifconfig` (on macOS/Linux) and look for the IPv4 Address under your active Wi-Fi/Ethernet adapter.
     - **For public VPS hosting**: Set to your server's domain or public IP (e.g. `http://your-vps-ip:5000`).
   - `FRONTEND_URL`: The accessible address of the frontend (e.g. `http://localhost:5173` in development, or matching `BASE_URL` in production serving mode).

---

## 🚀 Running the Application

First, bootstrap and install all dependencies in the root, frontend, and backend packages:
```bash
npm run install-all
```

### Option A: Hosting / Production Mode (Recommended)
In this mode, we build the static React frontend and let the Node.js backend serve it on a single port (`PORT`, default `5000`). This is ideal for hosting on a VPS or running on your local network since you only manage a single process and don't need a separate dev server.

1. **Build the Frontend**:
   ```bash
   npm run build-frontend
   ```
2. **Start the Unified Server**:
   ```bash
   npm start
   ```
3. Open your browser and navigate to the backend URL (e.g., `http://localhost:5000` or `http://<your-lan-ip>:5000`). The frontend will be served automatically, and the API endpoints + scheduler will be active.

---

### Option B: Local Development Mode
In development mode, we run the Vite dev server and the Express API server concurrently.

1. **Start Development Servers**:
   ```bash
   npm run dev
   ```
2. Vite will serve the hot-reloading frontend on `http://localhost:5173`, and Express will run the API on `http://localhost:5000`. The frontend will automatically proxy its requests to port 5000.

---

## Mobile App Install

The frontend now includes a web app manifest, icon, and service worker, so the production build can be installed on a phone as a Progressive Web App.

1. Build and start the unified server:
   ```bash
   npm run build-frontend
   npm start
   ```
2. Open `http://<your-computer-ip>:5000` on your phone while connected to the same network.
3. Use your browser menu:
   - Android Chrome: **Install app** or **Add to Home screen**
   - iPhone Safari: **Share** -> **Add to Home Screen**

For Play Store or App Store packaging later, this PWA can be wrapped with Capacitor once native dependencies are installed.

---

## Deploy Online

This project is now ready for Docker hosting. The Docker image builds the React frontend, serves it from the Express backend, runs the scheduler, and stores SQLite data in `DATA_DIR`.

### Netlify Frontend Deploy

Netlify can host the installable PWA frontend, but it should not be the only host for this app's current backend. The Express server, SQLite file, Nodemailer actions, and minute-by-minute scheduler need an always-on backend host.

1. Deploy the backend first on an always-on service such as Render, Railway, Fly.io, or a VPS.
2. Copy the backend public URL, for example:
   ```bash
   https://your-backend.example.com
   ```
3. Push this repository to GitHub.
4. In Netlify, create a new site from that GitHub repository.
5. Netlify will use `netlify.toml`:
   ```bash
   Build command: npm run build --prefix frontend
   Publish directory: frontend/dist
   ```
6. Add this Netlify environment variable:
   ```bash
   VITE_API_URL=https://your-backend.example.com
   ```
7. Deploy, open the Netlify URL on your phone, then use **Add to Home Screen**.

Do not set `VITE_API_URL` to `localhost`; phones and Netlify cannot reach your laptop's local backend.

### Recommended: Render Docker Service

1. Push this project to a GitHub repository.
2. Create a new Render **Blueprint** from the repository, or create a **Web Service** using Docker.
3. Keep the persistent disk mounted at:
   ```bash
   /data
   ```
4. Set these environment variables in the host dashboard:
   ```bash
   PORT=5000
   DATA_DIR=/data
   BASE_URL=https://your-app-url.onrender.com
   FRONTEND_URL=https://your-app-url.onrender.com
   GMAIL_USER=your_gmail_username@gmail.com
   GMAIL_APP_PASS=your_gmail_app_password
   EMAIL_TO=your_destination_email@gmail.com
   ```
5. Deploy the service. After it is live, open `https://your-app-url.onrender.com` on your phone and install it from the browser menu.

### Local Docker Check

If Docker Desktop is installed, test the hosted-style build locally:
```bash
docker compose up --build
```

Then open:
```bash
http://localhost:5000
```

---

## 📅 Features Walkthrough

### 1. Active Schedule Tab
- Shows a week grid with actual occurrences.
- **Done**: Click any pending occurrence and select **Mark Completed** to check it off. It turns green and enters the *Completed History* list.
- **Overdue**: If an occurrence reaches its end time without being checked off, the background job flags it as overdue, turns it red, adds it to the sidebar list, and emails you.
- **Reschedule**: Drag any block to a different day/hour, or drag its lower edge to adjust duration. Rescheduling an overdue task to the future returns it to the "pending" state.

### 2. Template Editor Tab
- Edit your standing recurring schedule here.
- Add a new block by clicking on the grid, or drag/resize existing blocks to edit times.
- Updates here instantly modify all upcoming *pending* occurrences on your active calendar while keeping past completed instances untouched.

### 3. Email Actions Flow
When an activity becomes overdue, click any action link in your Gmail alert:
- **Push to Tomorrow**: Marks today's task as pushed, and inserts a new one-off occurrence tomorrow at the same time.
- **Skip to Next Week**: Marks today's task as skipped, and it will reappear next week as normal.
- **Mark as Done Anyway**: Checks the task off as done with the current timestamp.

All email action links are token-protected. Once clicked, the token is consumed/rotated, making the link single-use and secure from replay attacks.

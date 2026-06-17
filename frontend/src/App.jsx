import React, { useState, useEffect, useRef, useCallback } from 'react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import {
  Calendar as CalendarIcon,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Plus,
  X,
  Sparkles,
  BookOpen,
  HelpCircle,
  Check,
  Flame,
  Target,
  TrendingUp,
  ListChecks,
  TimerReset,
  BarChart3,
  Circle,
  CircleCheck,
  CircleAlert,
  StickyNote,
  Sun,
  Moon,
  Bell
} from 'lucide-react';

// Automatically detect host IP / port configuration for development vs production hosting
const API_URL = import.meta.env.VITE_API_URL || (window.location.port === '5173'
  ? `${window.location.protocol}//${window.location.hostname}:5000`
  : '');

// Helper to format date object to YYYY-MM-DD
const formatDateStr = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Helper to get start and end of current view week (Mon to Sun)
const getWeekDates = (refDate = new Date()) => {
  const day = refDate.getDay(); // 0 = Sun, 1 = Mon, etc.
  const diff = refDate.getDate() - day + (day === 0 ? -6 : 1); // adjust when Sunday
  const monday = new Date(refDate);
  monday.setDate(diff);

  const dates = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    dates.push(d);
  }
  return dates;
};

const getDefaultRange = () => {
  const dates = getWeekDates(new Date());
  return {
    start: formatDateStr(dates[0]),
    end: formatDateStr(dates[6])
  };
};

const getStatusIcon = (status, size = 16) => {
  if (status === 'done') return <CircleCheck size={size} />;
  if (status === 'overdue') return <CircleAlert size={size} />;
  return <Circle size={size} />;
};

const reminderOptions = [0, 5, 10, 15, 30, 60];

export default function App() {
  const [activeTab, setActiveTab] = useState('schedule'); // 'schedule' | 'template' | 'stats'
  
  // Data States
  const [occurrences, setOccurrences] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [overdueItems, setOverdueItems] = useState([]);
  const [completedItems, setCompletedItems] = useState([]);
  const [stats, setStats] = useState(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem('timetable-theme');
    if (savedTheme) return savedTheme;
    return 'light'; // Default to light mode as requested by user
  });
  const [toast, setToast] = useState(null);
  
  // Calendar View Tracker
  const [currentRange, setCurrentRange] = useState(getDefaultRange());
  
  // Modal States
  const [showModal, setShowModal] = useState(null); // 'add' | 'view-occurrence' | 'view-template'
  const [selectedEvent, setSelectedEvent] = useState(null);
  
  // Form States
  const [formData, setFormData] = useState({
    title: '',
    notes: '',
    is_recurring: true,
    day_of_week: 1, // Monday
    specific_date: formatDateStr(new Date()),
    start_time: '09:00',
    end_time: '10:00',
    remind_minutes_before: 0
  });

  const calendarRef = useRef(null);

  // ----------------------------------------------------
  // API Calls
  // ----------------------------------------------------

  // Fetch occurrences for active calendar range
  const loadOccurrences = useCallback(async (start, end) => {
    if (!start || !end) return;
    try {
      const res = await fetch(`${API_URL}/api/occurrences?start=${start}&end=${end}`);
      if (res.ok) {
        const data = await res.json();
        setOccurrences(data);
      }
    } catch (err) {
      console.error('Error loading occurrences:', err);
    }
  }, []);

  // Fetch all template slots
  const loadTemplates = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/template`);
      if (res.ok) {
        const data = await res.json();
        setTemplates(data);
      }
    } catch (err) {
      console.error('Error loading templates:', err);
    }
  }, []);

  // Fetch all overdue occurrences in the system
  const loadOverdue = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/occurrences/overdue`);
      if (res.ok) {
        const data = await res.json();
        setOverdueItems(data);
      }
    } catch (err) {
      console.error('Error loading overdue items:', err);
    }
  }, []);

  // Fetch completed history log
  const loadCompleted = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/occurrences/completed`);
      if (res.ok) {
        const data = await res.json();
        setCompletedItems(data);
      }
    } catch (err) {
      console.error('Error loading completed history:', err);
    }
  }, []);

  const loadStats = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/stats`);
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error('Error loading stats:', err);
    }
  }, []);

  // Load all initial data and set up periodic polling (30s)
  useEffect(() => {
    Promise.all([
      loadTemplates(),
      loadOverdue(),
      loadCompleted(),
      loadStats(),
      loadOccurrences(currentRange.start, currentRange.end)
    ]).finally(() => setIsInitialLoading(false));

    const interval = setInterval(() => {
      loadOverdue();
      loadCompleted();
      loadStats();
      if (activeTab === 'schedule' && currentRange.start && currentRange.end) {
        loadOccurrences(currentRange.start, currentRange.end);
      }
    }, 30000); // 30 seconds

    return () => clearInterval(interval);
  }, [activeTab, currentRange, loadOccurrences, loadOverdue, loadCompleted, loadTemplates, loadStats]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('timetable-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(timeout);
  }, [toast]);

  // Handle tab switching
  useEffect(() => {
    if (activeTab === 'template') {
      loadTemplates();
    } else if (activeTab === 'stats') {
      loadStats();
    } else {
      loadOverdue();
      loadCompleted();
      if (currentRange.start && currentRange.end) {
        loadOccurrences(currentRange.start, currentRange.end);
      }
    }
  }, [activeTab, currentRange, loadOccurrences, loadTemplates, loadOverdue, loadCompleted, loadStats]);

  // Called when FullCalendar dates change (e.g. prev/next week)
  const handleDatesSet = (dateInfo) => {
    const startStr = dateInfo.startStr.split('T')[0];
    
    // FullCalendar endStr is exclusive. We subtract 1 day to find inclusive end date
    const endDate = new Date(dateInfo.end);
    endDate.setDate(endDate.getDate() - 1);
    const endStr = formatDateStr(endDate);
    
    setCurrentRange({ start: startStr, end: endStr });
    if (activeTab === 'schedule') {
      loadOccurrences(startStr, endStr);
    }
  };

  // ----------------------------------------------------
  // Form & Action Submissions
  // ----------------------------------------------------

  // Create slot (recurring or one-off)
  const handleCreateSlot = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_URL}/api/template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: formData.title,
          notes: formData.notes,
          day_of_week: parseInt(formData.day_of_week),
          start_time: formData.start_time,
          end_time: formData.end_time,
          is_recurring: formData.is_recurring ? 1 : 0,
          specific_date: formData.specific_date,
          remind_minutes_before: Number(formData.remind_minutes_before || 0)
        })
      });

      if (res.ok) {
        setShowModal(null);
        // Reset form
        setFormData({
          title: '',
          notes: '',
          is_recurring: true,
          day_of_week: 1,
          specific_date: formatDateStr(new Date()),
          start_time: '09:00',
          end_time: '10:00',
          remind_minutes_before: 0
        });
        
        // Reload
        loadTemplates();
        loadOverdue();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      } else {
        const err = await res.json();
        alert(`Failed to create task: ${err.error}`);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Execute Overdue Resolution Actions (done, skip, tomorrow)
  const handleOverdueAction = async (id, action) => {
    try {
      const res = await fetch(`${API_URL}/api/occurrences/${id}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action })
      });
      if (res.ok) {
        setShowModal(null);
        // Refresh states
        loadOverdue();
        loadCompleted();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Mark occurrence complete from list/details
  const handleMarkComplete = async (id) => {
    try {
      const res = await fetch(`${API_URL}/api/occurrences/${id}/complete`, {
        method: 'POST'
      });
      if (res.ok) {
        const completed = await res.json();
        setShowModal(null);
        loadOverdue();
        loadCompleted();
        const templatesRes = await fetch(`${API_URL}/api/template`);
        if (templatesRes.ok) {
          const nextTemplates = await templatesRes.json();
          setTemplates(nextTemplates);
          const completedTemplate = nextTemplates.find((item) => item.id === completed.slot_id);
          if (completedTemplate && [7, 30, 100].includes(completedTemplate.current_streak)) {
            setToast(`${completedTemplate.title} reached a ${completedTemplate.current_streak}-completion streak.`);
          }
        }
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Delete single occurrence
  const handleDeleteOccurrence = async (id) => {
    if (!confirm('Are you sure you want to delete this specific calendar occurrence?')) return;
    try {
      const res = await fetch(`${API_URL}/api/occurrences/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setShowModal(null);
        loadOverdue();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Delete template slot (standing schedule item)
  const handleDeleteTemplate = async (id) => {
    if (!confirm('Warning: Deleting this standing slot removes it from the weekly template and deletes all future pending occurrences. Historical completed/missed instances remain intact. Proceed?')) return;
    try {
      const res = await fetch(`${API_URL}/api/template/${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        setShowModal(null);
        loadTemplates();
        loadOverdue();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveOccurrenceNote = async () => {
    if (!selectedEvent) return;
    try {
      const res = await fetch(`${API_URL}/api/occurrences/${selectedEvent.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ occurrence_note: selectedEvent.occurrence_note || '' })
      });
      if (res.ok) {
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
        setToast('Note saved.');
      }
    } catch (err) {
      console.error(err);
    }
  };

  // ----------------------------------------------------
  // Drag and Drop & Resize Handlers
  // ----------------------------------------------------

  // Drag occurrence (Active Schedule)
  const handleOccurrenceDrop = async (info) => {
    const { event } = info;
    const newDate = formatDateStr(event.start);
    const newStartTime = String(event.start.getHours()).padStart(2, '0') + ':' + String(event.start.getMinutes()).padStart(2, '0');
    
    // Calculate end time
    let newEndTime;
    if (event.end) {
      newEndTime = String(event.end.getHours()).padStart(2, '0') + ':' + String(event.end.getMinutes()).padStart(2, '0');
    } else {
      // default to 1 hour later
      const endObj = new Date(event.start);
      endObj.setHours(endObj.getHours() + 1);
      newEndTime = String(endObj.getHours()).padStart(2, '0') + ':' + String(endObj.getMinutes()).padStart(2, '0');
    }

    try {
      const res = await fetch(`${API_URL}/api/occurrences/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: newDate,
          start_time: newStartTime,
          end_time: newEndTime
        })
      });
      
      if (res.ok) {
        loadOverdue();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      } else {
        info.revert();
      }
    } catch (err) {
      console.error(err);
      info.revert();
    }
  };

  // Resize occurrence (Active Schedule)
  const handleOccurrenceResize = async (info) => {
    const { event } = info;
    const newEndTime = String(event.end.getHours()).padStart(2, '0') + ':' + String(event.end.getMinutes()).padStart(2, '0');

    try {
      const res = await fetch(`${API_URL}/api/occurrences/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          end_time: newEndTime
        })
      });

      if (res.ok) {
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      } else {
        info.revert();
      }
    } catch (err) {
      console.error(err);
      info.revert();
    }
  };

  // Drag Template Slot (Template Editor)
  const handleTemplateDrop = async (info) => {
    const { event } = info;
    const newDayOfWeek = event.start.getDay(); // 0 = Sun, 1 = Mon, etc.
    const newStartTime = String(event.start.getHours()).padStart(2, '0') + ':' + String(event.start.getMinutes()).padStart(2, '0');
    
    let newEndTime;
    if (event.end) {
      newEndTime = String(event.end.getHours()).padStart(2, '0') + ':' + String(event.end.getMinutes()).padStart(2, '0');
    } else {
      const endObj = new Date(event.start);
      endObj.setHours(endObj.getHours() + 1);
      newEndTime = String(endObj.getHours()).padStart(2, '0') + ':' + String(endObj.getMinutes()).padStart(2, '0');
    }

    try {
      const res = await fetch(`${API_URL}/api/template/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          day_of_week: newDayOfWeek,
          start_time: newStartTime,
          end_time: newEndTime,
          is_recurring: 1
        })
      });

      if (res.ok) {
        loadTemplates();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      } else {
        info.revert();
      }
    } catch (err) {
      console.error(err);
      info.revert();
    }
  };

  // Resize Template Slot (Template Editor)
  const handleTemplateResize = async (info) => {
    const { event } = info;
    const newEndTime = String(event.end.getHours()).padStart(2, '0') + ':' + String(event.end.getMinutes()).padStart(2, '0');

    try {
      const res = await fetch(`${API_URL}/api/template/${event.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          end_time: newEndTime
        })
      });

      if (res.ok) {
        loadTemplates();
        if (currentRange.start) {
          loadOccurrences(currentRange.start, currentRange.end);
        }
      } else {
        info.revert();
      }
    } catch (err) {
      console.error(err);
      info.revert();
    }
  };

  // ----------------------------------------------------
  // Calendar Grid Selection (Click Cell to Add)
  // ----------------------------------------------------
  const handleSelectSlot = (info) => {
    const startDate = new Date(info.start);
    const endDate = new Date(info.end);
    
    const dateStr = formatDateStr(startDate);
    const dayOfWeek = startDate.getDay();
    
    const startTimeStr = String(startDate.getHours()).padStart(2, '0') + ':' + String(startDate.getMinutes()).padStart(2, '0');
    const endTimeStr = String(endDate.getHours()).padStart(2, '0') + ':' + String(endDate.getMinutes()).padStart(2, '0');

    setFormData({
      title: '',
      notes: '',
      is_recurring: activeTab === 'template', // default recurring if clicked in template tab
      day_of_week: dayOfWeek,
      specific_date: dateStr,
      start_time: startTimeStr,
      end_time: endTimeStr,
      remind_minutes_before: 0
    });
    
    setShowModal('add');
  };

  // Handle clicking on an existing event block
  const handleEventClick = (info) => {
    const { event } = info;
    if (activeTab === 'schedule') {
      setSelectedEvent({
        id: event.id,
        title: event.title,
        notes: event.extendedProps.notes,
        occurrence_note: event.extendedProps.occurrence_note,
        date: event.startStr.split('T')[0],
        start_time: event.extendedProps.start_time,
        end_time: event.extendedProps.end_time,
        status: event.extendedProps.status,
        slot_id: event.extendedProps.slot_id,
        completion_time: event.extendedProps.completion_time
      });
      setShowModal('view-occurrence');
    } else {
      setSelectedEvent({
        id: event.id,
        title: event.title,
        notes: event.extendedProps.notes,
        day_of_week: event.extendedProps.day_of_week,
        start_time: event.extendedProps.start_time,
        end_time: event.extendedProps.end_time,
        is_recurring: event.extendedProps.is_recurring,
        remind_minutes_before: event.extendedProps.remind_minutes_before,
        current_streak: event.extendedProps.current_streak,
        best_streak: event.extendedProps.best_streak
      });
      setShowModal('view-template');
    }
  };

  // ----------------------------------------------------
  // Mapping API Data to Calendar Objects
  // ----------------------------------------------------

  // Convert occurrences to FullCalendar items
  const getOccurrenceEvents = () => {
    return occurrences.map((occ) => {
      let className = 'event-pending';
      if (occ.status === 'done') className = 'event-done';
      else if (occ.status === 'overdue') className = 'event-overdue';
      else if (occ.status === 'skipped') className = 'event-skipped';
      else if (occ.status === 'pushed') className = 'event-pushed';

      return {
        id: occ.id,
        title: occ.title,
        start: `${occ.date}T${occ.start_time}:00`,
        end: `${occ.date}T${occ.end_time}:00`,
        classNames: [className],
        extendedProps: {
          notes: occ.notes,
          occurrence_note: occ.occurrence_note,
          status: occ.status,
          slot_id: occ.slot_id,
          start_time: occ.start_time,
          end_time: occ.end_time,
          completion_time: occ.completion_time
        }
      };
    });
  };

  // Convert template slots to FullCalendar items by placing them in the current calendar week
  const getTemplateEvents = () => {
    if (!currentRange.start) return [];
    
    // Find the Monday of the week currently loaded in FullCalendar
    const weekDates = getWeekDates(new Date(currentRange.start + 'T12:00:00'));

    return templates.map((slot) => {
      // Find the date in the current week that matches slot.day_of_week
      let dateObj;
      if (slot.is_recurring) {
        // day_of_week in slot: 0 = Sun, 1 = Mon, etc.
        // weekDates: [Mon, Tue, Wed, Thu, Fri, Sat, Sun]
        // Mon is index 0 (getDay === 1), Sun is index 6 (getDay === 0)
        dateObj = weekDates.find((d) => d.getDay() === slot.day_of_week);
      } else {
        // One-off slot, map it to its specific date
        dateObj = new Date(slot.specific_date + 'T12:00:00');
      }

      if (!dateObj) return null;

      const dateStr = formatDateStr(dateObj);

      return {
        id: slot.id,
        title: slot.title + (!slot.is_recurring ? ' (One-off)' : ''),
        start: `${dateStr}T${slot.start_time}:00`,
        end: `${dateStr}T${slot.end_time}:00`,
        classNames: ['event-template'],
        extendedProps: {
          notes: slot.notes,
          is_recurring: slot.is_recurring,
          day_of_week: slot.day_of_week,
          start_time: slot.start_time,
          end_time: slot.end_time,
          remind_minutes_before: slot.remind_minutes_before,
          current_streak: slot.current_streak,
          best_streak: slot.best_streak
        }
      };
    }).filter(Boolean);
  };

  const getDayName = (dayNum) => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[dayNum];
  };

  const todayStr = formatDateStr(new Date());
  const now = new Date();
  const todayItems = occurrences.filter((item) => item.date === todayStr);
  const todayDone = todayItems.filter((item) => item.status === 'done').length;
  const todayPending = todayItems.filter((item) => item.status === 'pending').length;
  const todayProgress = todayItems.length ? Math.round((todayDone / todayItems.length) * 100) : 0;
  const weekResolved = occurrences.filter((item) => ['done', 'skipped', 'pushed'].includes(item.status)).length;
  const weekCompletion = occurrences.length ? Math.round((weekResolved / occurrences.length) * 100) : 0;
  const nextOccurrence = occurrences
    .filter((item) => item.status === 'pending')
    .map((item) => ({
      ...item,
      startsAt: new Date(`${item.date}T${item.start_time}:00`)
    }))
    .filter((item) => item.startsAt >= now)
    .sort((a, b) => a.startsAt - b.startsAt)[0];
  const completedDates = new Set(completedItems.map((item) => item.date));
  const streakStart = completedDates.has(todayStr) ? new Date() : new Date(Date.now() - 86400000);
  let habitStreak = 0;
  for (let dayOffset = 0; dayOffset < 30; dayOffset += 1) {
    const checkDate = new Date(streakStart);
    checkDate.setDate(streakStart.getDate() - dayOffset);
    if (!completedDates.has(formatDateStr(checkDate))) break;
    habitStreak += 1;
  }
  const focusMessage = overdueItems.length
    ? 'Clear overdue items first to protect your rhythm.'
    : todayPending > 0
      ? 'Keep the next task small and finishable.'
      : 'Today is clean. Plan tomorrow before you stop.';
  const nextTimeLabel = nextOccurrence
    ? `${nextOccurrence.date === todayStr ? 'Today' : nextOccurrence.date} at ${nextOccurrence.start_time}`
    : 'No upcoming pending activity';
  const templateStreaks = new Map(templates.map((slot) => [slot.id, slot]));
  const occurrencesWithStreaks = occurrences.map((item) => ({
    ...item,
    current_streak: templateStreaks.get(item.slot_id)?.current_streak || 0,
    best_streak: templateStreaks.get(item.slot_id)?.best_streak || 0
  }));
  const agendaItems = occurrencesWithStreaks
    .filter((item) => activeTab !== 'schedule' || item.date >= todayStr)
    .sort((a, b) => `${a.date}T${a.start_time}`.localeCompare(`${b.date}T${b.start_time}`));
  const groupedAgenda = agendaItems.reduce((groups, item) => {
    if (!groups[item.date]) groups[item.date] = [];
    groups[item.date].push(item);
    return groups;
  }, {});
  const heatmapByDate = new Map((stats?.heatmap || []).map((day) => [day.date, day]));
  const heatmapDates = Array.from({ length: 84 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (83 - index));
    const dateStr = formatDateStr(date);
    return heatmapByDate.get(dateStr) || { date: dateStr, done_count: 0, total_count: 0, rate: 0 };
  });
  const renderAgendaItem = (item) => (
    <article key={item.id} className={`agenda-item status-${item.status}`} onClick={() => {
      setSelectedEvent({
        id: item.id,
        title: item.title,
        notes: item.notes,
        occurrence_note: item.occurrence_note,
        date: item.date,
        start_time: item.start_time,
        end_time: item.end_time,
        status: item.status,
        slot_id: item.slot_id,
        completion_time: item.completion_time
      });
      setShowModal('view-occurrence');
    }}>
      <div className="agenda-status">{getStatusIcon(item.status, 18)}</div>
      <div className="agenda-main">
        <div className="agenda-title-row">
          <strong>{item.title}</strong>
          {item.current_streak > 0 && <span className="streak-pill"><Flame size={13} /> {item.current_streak}</span>}
          {item.occurrence_note && <StickyNote size={14} className="note-indicator" />}
        </div>
        <span>{item.start_time} - {item.end_time}</span>
      </div>
      {item.status === 'pending' && (
        <button
          className="agenda-done-btn"
          onClick={(event) => {
            event.stopPropagation();
            handleMarkComplete(item.id);
          }}
        >
          <Check size={18} />
          Done
        </button>
      )}
    </article>
  );

  return (
    <div className="app-container">
      {/* Header bar with Navigation tabs */}
      <header className="app-header glass-panel">
        <div className="brand-section">
          <div className="brand-icon">
            <CalendarIcon size={20} />
          </div>
          <div>
            <h1 className="brand-title">Weekly Timetable</h1>
            <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Personal Scheduler</span>
          </div>
        </div>

        <div className="nav-tabs">
          <button
            onClick={() => setActiveTab('schedule')}
            className={`tab-btn ${activeTab === 'schedule' ? 'active' : ''}`}
          >
            <CalendarIcon size={16} />
            Active Schedule
          </button>
          <button
            onClick={() => setActiveTab('template')}
            className={`tab-btn ${activeTab === 'template' ? 'active' : ''}`}
          >
            <BookOpen size={16} />
            Template Editor
          </button>
          <button
            onClick={() => setActiveTab('stats')}
            className={`tab-btn ${activeTab === 'stats' ? 'active' : ''}`}
          >
            <BarChart3 size={16} />
            Stats
          </button>
        </div>

        <div className="header-actions">
          <button
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title="Toggle light and dark mode"
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>
          <span className={`timetable-mode-badge mode-${activeTab}`}>
            {activeTab === 'template' ? 'Template Mode' : activeTab === 'stats' ? 'Stats' : 'Live Timetable'}
          </span>
        </div>
      </header>

      {/* Main Panel grid */}
      <div className="dashboard-grid">
        {/* Sidebar panels */}
        <aside className="sidebar">
          {activeTab === 'schedule' ? (
            <>
              <section className="sidebar-widget habit-coach-panel">
                <div className="coach-heading">
                  <div>
                    <p className="eyebrow">Habit Coach</p>
                    <h2>Build the day one block at a time</h2>
                  </div>
                  <Sparkles size={20} />
                </div>
                <div className="coach-focus">{focusMessage}</div>
                <div className="mini-stat-grid">
                  <div className="mini-stat-card">
                    <Flame size={16} />
                    <strong>{habitStreak}</strong>
                    <span>day streak</span>
                  </div>
                  <div className="mini-stat-card">
                    <Target size={16} />
                    <strong>{todayProgress}%</strong>
                    <span>today done</span>
                  </div>
                </div>
              </section>

              {/* Quick Add Button */}
              <button className="btn-primary" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px' }} onClick={() => setShowModal('add')}>
                <Plus size={18} />
                Create Activity
              </button>

              {/* Overdue Section */}
              <div className="sidebar-widget glass-panel" style={{ borderColor: overdueItems.length > 0 ? 'var(--color-danger-border)' : 'var(--border-color)' }}>
                <h2 className="widget-title" style={{ color: overdueItems.length > 0 ? 'var(--color-danger)' : 'var(--text-primary)' }}>
                  <AlertTriangle size={16} />
                  Overdue Items ({overdueItems.length})
                </h2>
                <div className="overdue-list">
                  {overdueItems.length === 0 ? (
                    <p className="empty-state">No overdue items. Great job!</p>
                  ) : (
                    overdueItems.map((item) => (
                      <div key={item.id} className="overdue-card">
                        <div className="overdue-card-header">{item.title}</div>
                        <div className="overdue-card-time">
                          <span>{item.date} • {item.start_time} - {item.end_time}</span>
                        </div>
                        <div className="overdue-actions">
                          <button onClick={() => handleOverdueAction(item.id, 'tomorrow')} className="overdue-btn push" title="Add one-off for tomorrow">Tomorrow</button>
                          <button onClick={() => handleOverdueAction(item.id, 'skip')} className="overdue-btn skip" title="Skip this occurrence">Skip</button>
                          <button onClick={() => handleOverdueAction(item.id, 'done')} className="overdue-btn done" title="Mark as done anyway">Done</button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Completed History Section */}
              <div className="sidebar-widget glass-panel">
                <h2 className="widget-title" style={{ color: 'var(--color-success)' }}>
                  <CheckCircle2 size={16} />
                  Completed History
                </h2>
                <div className="history-list">
                  {completedItems.length === 0 ? (
                    <p className="empty-state">No items completed yet.</p>
                  ) : (
                    completedItems.map((item) => (
                      <div key={item.id} className="history-card">
                        <div className="history-details">
                          <span className="history-title">{item.title}</span>
                          <span className="history-time">Done {item.date} at {item.completion_time ? new Date(item.completion_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                        </div>
                        <Check size={14} className="history-check" />
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          ) : activeTab === 'template' ? (
            <>
              {/* Template Editor Sidebar Widgets */}
              <button className="btn-primary" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px' }} onClick={() => setShowModal('add')}>
                <Plus size={18} />
                Add Recurring Slot
              </button>

              <div className="sidebar-widget glass-panel">
                <h2 className="widget-title">
                  <HelpCircle size={16} />
                  How it Works
                </h2>
                <div style={{ fontSize: '13px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '10px', lineHeight: '1.6' }}>
                  <p><strong>Standing Weekly Template</strong>: Define your default routine slots (e.g. Gym every Monday at 6:00 AM).</p>
                  <p><strong>Auto-generation</strong>: The system automatically generates real date-linked "occurrences" for each week.</p>
                  <p><strong>Future Updates</strong>: Changes to recurring slots here immediately update all upcoming <em>pending</em> instances on your active schedule.</p>
                </div>
              </div>
            </>
          ) : (
            <div className="sidebar-widget glass-panel">
              <h2 className="widget-title">
                <BarChart3 size={16} />
                Habit Stats
              </h2>
              <p className="empty-state">Your last 12 weeks of consistency, drawn from completed schedule history.</p>
            </div>
          )}
        </aside>

        {/* Main Grid View */}
        <main className="main-content glass-panel">
          {isInitialLoading ? (
            <section className="skeleton-stack">
              <div className="skeleton-line wide" />
              <div className="skeleton-grid">
                <div className="skeleton-card" />
                <div className="skeleton-card" />
                <div className="skeleton-card" />
              </div>
              <div className="skeleton-calendar" />
            </section>
          ) : activeTab === 'stats' ? (
            <section className="stats-view">
              <div className="stats-header">
                <div>
                  <p className="eyebrow">Last 12 Weeks</p>
                  <h2>Completion Heatmap</h2>
                </div>
                <BarChart3 size={22} />
              </div>
              <div className="heatmap-grid">
                {heatmapDates.map((day) => (
                  <span
                    key={day.date}
                    className={`heat-cell level-${day.total_count === 0 ? 0 : Math.ceil(day.rate * 4)}`}
                    title={`${day.date}: ${day.done_count}/${day.total_count} done`}
                  />
                ))}
              </div>
              <div className="stats-cards">
                <div className="stat-card">
                  <span>30-day completion</span>
                  <strong>{stats?.last30?.completion_rate || 0}%</strong>
                </div>
                <div className="stat-card">
                  <span>Longest current streak</span>
                  <strong>{stats?.current_longest_streak || 0}</strong>
                </div>
                <div className="stat-card">
                  <span>30-day overdue</span>
                  <strong>{stats?.last30?.overdue_count || 0}</strong>
                </div>
              </div>
            </section>
          ) : activeTab === 'schedule' && (
            <section className="today-strip">
              <div className="today-card primary">
                <div className="today-icon"><ListChecks size={18} /></div>
                <div>
                  <span>Today</span>
                  <strong>{todayDone}/{todayItems.length || 0} completed</strong>
                </div>
              </div>
              <div className="today-card">
                <div className="today-icon"><Clock size={18} /></div>
                <div>
                  <span>Next up</span>
                  <strong>{nextOccurrence ? nextOccurrence.title : 'All clear'}</strong>
                  <small>{nextTimeLabel}</small>
                </div>
              </div>
              <div className="today-card">
                <div className="today-icon"><TrendingUp size={18} /></div>
                <div>
                  <span>Week rhythm</span>
                  <strong>{weekCompletion}% resolved</strong>
                  <small>{occurrences.length} scheduled blocks</small>
                </div>
              </div>
              <div className={`today-card ${overdueItems.length ? 'attention' : ''}`}>
                <div className="today-icon"><TimerReset size={18} /></div>
                <div>
                  <span>Recovery queue</span>
                  <strong>{overdueItems.length} overdue</strong>
                  <small>{todayPending} pending today</small>
                </div>
              </div>
            </section>
          )}

          {activeTab === 'schedule' && !isInitialLoading && (
            <section className="agenda-view">
              {Object.keys(groupedAgenda).length === 0 ? (
                <div className="friendly-empty">
                  <CheckCircle2 size={28} />
                  <strong>No scheduled activities here.</strong>
                  <span>Add one when you want this day to carry a habit.</span>
                </div>
              ) : (
                Object.entries(groupedAgenda).map(([date, items]) => (
                  <div key={date} className="agenda-day">
                    <h3>{date === todayStr ? 'Today' : date}</h3>
                    {items.map(renderAgendaItem)}
                  </div>
                ))
              )}
            </section>
          )}

          {activeTab !== 'stats' && !isInitialLoading && (
            <div className={`calendar-shell ${activeTab === 'schedule' ? 'schedule-calendar' : 'template-calendar'}`}>
              <FullCalendar
                ref={calendarRef}
                plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
                initialView={window.innerWidth < 768 ? 'timeGridDay' : 'timeGridWeek'}
                headerToolbar={{
                  left: 'prev,next today',
                  center: 'title',
                  right: 'timeGridWeek,timeGridDay'
                }}
                allDaySlot={false}
                slotMinTime="05:00:00"
                slotMaxTime="23:00:00"
                firstDay={1} // Monday first
                editable={true}
                selectable={true}
                selectMirror={true}
                datesSet={handleDatesSet}
                select={handleSelectSlot}
                eventClick={handleEventClick}
                eventContent={(eventInfo) => (
                  <div className="event-content">
                    {activeTab === 'schedule' ? getStatusIcon(eventInfo.event.extendedProps.status, 12) : <BookOpen size={12} />}
                    <span>{eventInfo.event.title}</span>
                    {eventInfo.event.extendedProps.current_streak > 0 && (
                      <span className="event-streak"><Flame size={10} /> {eventInfo.event.extendedProps.current_streak}</span>
                    )}
                    {eventInfo.event.extendedProps.occurrence_note && <StickyNote size={11} />}
                  </div>
                )}
                events={activeTab === 'schedule' ? getOccurrenceEvents() : getTemplateEvents()}
                eventDrop={activeTab === 'schedule' ? handleOccurrenceDrop : handleTemplateDrop}
                eventResize={activeTab === 'schedule' ? handleOccurrenceResize : handleTemplateResize}
                eventTimeFormat={{
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                }}
              />
            </div>
          )}
        </main>
      </div>

      {/* Floating quick add button */}
      {activeTab !== 'stats' && (
        <button className="floating-add-btn" onClick={() => setShowModal('add')} title="Create new event">
          <Plus size={24} />
        </button>
      )}

      {toast && (
        <div className="toast">
          <Sparkles size={16} />
          <span>{toast}</span>
        </div>
      )}

      {/* ====================================================
          MODAL: ADD / EDIT SLOT
          ==================================================== */}
      {showModal === 'add' && (
        <div className="modal-overlay">
          <form className="modal-content" onSubmit={handleCreateSlot}>
            <div className="modal-header">
              <h3 className="modal-title">Create Activity</h3>
              <button type="button" className="modal-close" onClick={() => setShowModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="form-group">
              <label className="form-label">Title</label>
              <input
                type="text"
                className="form-input"
                required
                placeholder="e.g. Gym session, Study"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Notes / Description</label>
              <textarea
                className="form-input"
                rows={2}
                placeholder="Optional notes..."
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              />
            </div>

            <div className="form-group">
              <label className="form-checkbox-label">
                <input
                  type="checkbox"
                  checked={formData.is_recurring}
                  onChange={(e) => setFormData({ ...formData, is_recurring: e.target.checked })}
                />
                Repeats every week (Standing schedule)
              </label>
            </div>

            {formData.is_recurring ? (
              <div className="form-group">
                <label className="form-label">Day of Week</label>
                <select
                  className="form-select"
                  value={formData.day_of_week}
                  onChange={(e) => setFormData({ ...formData, day_of_week: parseInt(e.target.value) })}
                >
                  <option value={1}>Monday</option>
                  <option value={2}>Tuesday</option>
                  <option value={3}>Wednesday</option>
                  <option value={4}>Thursday</option>
                  <option value={5}>Friday</option>
                  <option value={6}>Saturday</option>
                  <option value={0}>Sunday</option>
                </select>
              </div>
            ) : (
              <div className="form-group">
                <label className="form-label">Scheduled Date</label>
                <input
                  type="date"
                  className="form-input"
                  required
                  value={formData.specific_date}
                  onChange={(e) => setFormData({ ...formData, specific_date: e.target.value })}
                />
              </div>
            )}

            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label">Start Time</label>
                <input
                  type="time"
                  className="form-input"
                  required
                  value={formData.start_time}
                  onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">End Time</label>
                <input
                  type="time"
                  className="form-input"
                  required
                  value={formData.end_time}
                  onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Pre-task reminder</label>
              <select
                className="form-select"
                value={formData.remind_minutes_before}
                onChange={(e) => setFormData({ ...formData, remind_minutes_before: Number(e.target.value) })}
              >
                {reminderOptions.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? 'Off' : `${minutes} minutes before`}
                  </option>
                ))}
              </select>
            </div>

            <div className="btn-row">
              <button type="button" className="btn-secondary" onClick={() => setShowModal(null)}>Cancel</button>
              <button type="submit" className="btn-primary">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* ====================================================
          MODAL: VIEW OCCURRENCE DETAILS & ACTIONS
          ==================================================== */}
      {showModal === 'view-occurrence' && selectedEvent && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Activity Occurrence</h3>
              <button className="modal-close" onClick={() => setShowModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="detail-row">
                <span className="detail-label">Title</span>
                <span className="detail-value" style={{ fontWeight: 600, fontSize: '16px' }}>{selectedEvent.title}</span>
              </div>

              {selectedEvent.notes && (
                <div className="detail-row">
                  <span className="detail-label">Notes</span>
                  <span className="detail-value" style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>{selectedEvent.notes}</span>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Occurrence Note</label>
                <textarea
                  className="form-input"
                  rows={2}
                  maxLength={180}
                  placeholder="e.g. skipped because I was traveling"
                  value={selectedEvent.occurrence_note || ''}
                  onChange={(e) => setSelectedEvent({ ...selectedEvent, occurrence_note: e.target.value })}
                />
                <button className="btn-secondary compact-btn" onClick={handleSaveOccurrenceNote}>
                  <StickyNote size={14} />
                  Save Note
                </button>
              </div>

              <div className="form-row-2">
                <div className="detail-row">
                  <span className="detail-label">Date</span>
                  <span className="detail-value">{selectedEvent.date}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Time Slot</span>
                  <span className="detail-value">{selectedEvent.start_time} – {selectedEvent.end_time}</span>
                </div>
              </div>

              <div className="detail-row">
                <span className="detail-label">Status</span>
                <div>
                  <span className={`badge badge-${selectedEvent.status}`}>
                    {selectedEvent.status}
                  </span>
                </div>
              </div>

              {selectedEvent.status === 'overdue' && (
                <div style={{ background: 'var(--color-danger-bg)', border: '1px solid var(--color-danger-border)', padding: '12px', borderRadius: '8px', fontSize: '13px', color: 'var(--event-overdue-text)' }}>
                  <strong>Overdue Workflow Active:</strong> What would you like to do with this missed item?
                </div>
              )}
            </div>

            <div className="btn-row" style={{ flexDirection: 'column', gap: '8px', marginTop: '10px' }}>
              {selectedEvent.status === 'overdue' ? (
                <>
                  <button onClick={() => handleOverdueAction(selectedEvent.id, 'tomorrow')} className="btn-primary" style={{ backgroundColor: 'var(--color-warning)' }}>
                    Push to Tomorrow
                  </button>
                  <button onClick={() => handleOverdueAction(selectedEvent.id, 'skip')} className="btn-secondary">
                    Skip to Next Week
                  </button>
                  <button onClick={() => handleOverdueAction(selectedEvent.id, 'done')} className="btn-primary" style={{ backgroundColor: 'var(--color-success)' }}>
                    Mark Done Anyway
                  </button>
                </>
              ) : selectedEvent.status === 'pending' ? (
                <button onClick={() => handleMarkComplete(selectedEvent.id)} className="btn-primary" style={{ backgroundColor: 'var(--color-success)' }}>
                  Mark Completed
                </button>
              ) : null}
              
              <div style={{ display: 'flex', gap: '10px', width: '100%', marginTop: '6px' }}>
                <button onClick={() => handleDeleteOccurrence(selectedEvent.id)} className="btn-danger" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                  <Trash2 size={14} /> Delete Instance
                </button>
                <button onClick={() => setShowModal(null)} className="btn-secondary" style={{ flex: 1 }}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================
          MODAL: VIEW TEMPLATE SLOT & ACTIONS
          ==================================================== */}
      {showModal === 'view-template' && selectedEvent && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Template Slot</h3>
              <button className="modal-close" onClick={() => setShowModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="detail-row">
                <span className="detail-label">Title</span>
                <span className="detail-value" style={{ fontWeight: 600, fontSize: '16px' }}>{selectedEvent.title}</span>
              </div>

              {selectedEvent.notes && (
                <div className="detail-row">
                  <span className="detail-label">Notes</span>
                  <span className="detail-value" style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>{selectedEvent.notes}</span>
                </div>
              )}

              <div className="form-row-2">
                <div className="detail-row">
                  <span className="detail-label">Day of Week</span>
                  <span className="detail-value">{selectedEvent.is_recurring ? getDayName(selectedEvent.day_of_week) : 'One-off'}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Default Time</span>
                  <span className="detail-value">{selectedEvent.start_time} – {selectedEvent.end_time}</span>
                </div>
              </div>

              <div className="template-detail-stats">
                <span><Flame size={14} /> Current {selectedEvent.current_streak || 0}</span>
                <span><TrendingUp size={14} /> Best {selectedEvent.best_streak || 0}</span>
                <span><Bell size={14} /> {selectedEvent.remind_minutes_before ? `${selectedEvent.remind_minutes_before} min before` : 'Reminder off'}</span>
              </div>
            </div>

            <div className="btn-row" style={{ marginTop: '15px' }}>
              <button onClick={() => handleDeleteTemplate(selectedEvent.id)} className="btn-danger" style={{ marginRight: 'auto', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Trash2 size={14} /> Delete
              </button>
              <button onClick={() => setShowModal(null)} className="btn-secondary">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

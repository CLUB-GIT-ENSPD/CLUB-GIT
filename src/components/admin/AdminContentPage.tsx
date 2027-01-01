import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Check, FolderPlus, ListTodo, XCircle } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { EventItem, Pole, ProjectStatus, TaskPriority } from '../../types';
import { hasPermission } from '../../lib/permissions';

type ContentTab = 'projects' | 'tasks' | 'events' | 'applications';

const fieldClass =
  'w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white';

export const AdminContentPage: React.FC = () => {
  const {
    currentUser,
    projects,
    tasks,
    events,
    directoryUsers,
    adminProjectApplications,
    createProject,
    createTask,
    createEvent,
    decideProjectApplication,
    refreshAdminData,
  } = useApp();

  const [tab, setTab] = useState<ContentTab>('projects');
  const [projectForm, setProjectForm] = useState({
    title: '',
    shortDesc: '',
    fullDesc: '',
    pole: 'Dev & Cloud' as Pole,
    status: 'En R&D' as ProjectStatus,
    leadId: '',
    tags: '',
  });
  const [taskForm, setTaskForm] = useState({
    projectId: '',
    title: '',
    description: '',
    assignedToId: '',
    priority: 'Moyenne' as TaskPriority,
    points: 40,
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  });
  const [eventForm, setEventForm] = useState({
    projectId: '',
    title: '',
    type: 'Atelier' as EventItem['type'],
    date: '',
    time: '',
    location: '',
    description: '',
    speaker: '',
    capacity: 30,
  });
  const taskProjects = useMemo(
    () => projects.filter(project => currentUser?.role === 'admin' || project.leadId === currentUser?.id),
    [projects, currentUser]
  );
  const projectLeads = useMemo(
    () => directoryUsers.filter(user => user.role === 'chef_projet' || user.role === 'admin'),
    [directoryUsers]
  );

  useEffect(() => {
    void refreshAdminData();
  }, [refreshAdminData]);

  useEffect(() => {
    if (currentUser && !projectLeads.some(user => user.id === projectForm.leadId)) {
      const defaultLead = currentUser.role === 'admin'
        ? currentUser
        : projectLeads[0];
      const leadId = defaultLead?.id || '';
      if (projectForm.leadId !== leadId) {
        setProjectForm(form => ({ ...form, leadId }));
      }
    }
  }, [currentUser, projectLeads, projectForm.leadId]);

  useEffect(() => {
    if (taskProjects.length > 0 && !taskProjects.some(project => project.id === taskForm.projectId)) {
      setTaskForm(form => ({ ...form, projectId: taskProjects[0].id, assignedToId: '' }));
    }
  }, [taskProjects, taskForm.projectId]);

  const selectedProject = projects.find(project => project.id === taskForm.projectId);
  const eligibleAssignees = useMemo(() => {
    if (!selectedProject) return [];
    const approvedMemberIds = new Set(
      adminProjectApplications
        .filter(application => application.projectId === selectedProject.id && application.status === 'accepted')
        .map(application => application.userId)
    );
    return directoryUsers.filter(
      user => user.id === selectedProject.leadId || approvedMemberIds.has(user.id)
    );
  }, [adminProjectApplications, directoryUsers, selectedProject]);

  useEffect(() => {
    if (eligibleAssignees.length > 0 && !eligibleAssignees.some(user => user.id === taskForm.assignedToId)) {
      setTaskForm(form => ({ ...form, assignedToId: eligibleAssignees[0].id }));
    }
  }, [eligibleAssignees, taskForm.assignedToId]);

  const submitProject = async (event: React.FormEvent) => {
    event.preventDefault();
    const created = await createProject({
      title: projectForm.title,
      shortDesc: projectForm.shortDesc,
      fullDesc: projectForm.fullDesc || projectForm.shortDesc,
      pole: projectForm.pole,
      status: projectForm.status,
      leadId: projectForm.leadId,
      leadName: directoryUsers.find(user => user.id === projectForm.leadId)?.name || currentUser?.name || '',
      image: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      tags: projectForm.tags.split(',').map(tag => tag.trim()).filter(Boolean),
      featured: false,
    });
    if (created) {
      setProjectForm(form => ({ ...form, title: '', shortDesc: '', fullDesc: '', tags: '' }));
    }
  };

  const submitTask = async (event: React.FormEvent) => {
    event.preventDefault();
    const project = projects.find(candidate => candidate.id === taskForm.projectId);
    const assignee = eligibleAssignees.find(candidate => candidate.id === taskForm.assignedToId);
    if (!project || !assignee) return;
    const created = await createTask({
      projectId: project.id,
      projectTitle: project.title,
      title: taskForm.title,
      description: taskForm.description,
      assignedToId: assignee.id,
      assignedToName: assignee.name,
      status: 'todo',
      priority: taskForm.priority,
      points: taskForm.points,
      dueDate: taskForm.dueDate,
    });
    if (created) setTaskForm(form => ({ ...form, title: '', description: '' }));
  };

  const submitEvent = async (event: React.FormEvent) => {
    event.preventDefault();
    const created = await createEvent({
      ...(eventForm.projectId ? { projectId: eventForm.projectId } : {}),
      title: eventForm.title,
      type: eventForm.type,
      date: eventForm.date,
      time: eventForm.time,
      location: eventForm.location,
      description: eventForm.description,
      ...(eventForm.speaker.trim() ? { speaker: eventForm.speaker.trim() } : {}),
      capacity: eventForm.capacity,
      bannerImage: '/src/assets/images/hero_enspd_tech_hub_1794513911161.jpg',
      isUpcoming: true,
    });
    if (created) {
      setEventForm(form => ({
        ...form,
        title: '',
        date: '',
        time: '',
        location: '',
        description: '',
        speaker: '',
      }));
    }
  };

  const pendingApplications = adminProjectApplications.filter(application => application.status === 'en_attente');
  const canManageProjects = hasPermission(currentUser, 'manage_projects');
  const canManageTasks = hasPermission(currentUser, 'manage_tasks');
  const canManageEvents = hasPermission(currentUser, 'manage_events');
  const tabs: { id: ContentTab; label: string; count: number; icon: React.ReactNode }[] = [
    ...(canManageProjects
      ? [
          { id: 'projects' as const, label: 'Projets', count: projects.length, icon: <FolderPlus className="w-4 h-4" /> },
          { id: 'applications' as const, label: 'Demandes projet', count: pendingApplications.length, icon: <Check className="w-4 h-4" /> },
        ]
      : []),
    ...(canManageTasks
      ? [{ id: 'tasks' as const, label: 'Tâches', count: tasks.length, icon: <ListTodo className="w-4 h-4" /> }]
      : []),
    ...(canManageEvents
      ? [{ id: 'events' as const, label: 'Événements', count: events.length, icon: <CalendarPlus className="w-4 h-4" /> }]
      : []),
  ];

  useEffect(() => {
    if (!tabs.some(item => item.id === tab) && tabs[0]) {
      setTab(tabs[0].id);
    }
  }, [tab, canManageProjects, canManageTasks, canManageEvents]);

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">Gestion des contenus</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Créez les contenus visibles et validez les demandes pour rejoindre un projet.
        </p>
      </header>

      <nav className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {tabs.map(item => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 ${
              tab === item.id
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950 dark:border-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            <span className="font-mono opacity-70">{item.count}</span>
          </button>
        ))}
      </nav>

      {tab === 'projects' && canManageProjects && (
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <form onSubmit={submitProject} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Créer un projet</h3>
            <input required maxLength={140} className={fieldClass} placeholder="Nom du projet" value={projectForm.title} onChange={event => setProjectForm({ ...projectForm, title: event.target.value })} />
            <input required maxLength={300} className={fieldClass} placeholder="Résumé court" value={projectForm.shortDesc} onChange={event => setProjectForm({ ...projectForm, shortDesc: event.target.value })} />
            <textarea maxLength={5000} rows={3} className={fieldClass} placeholder="Description détaillée" value={projectForm.fullDesc} onChange={event => setProjectForm({ ...projectForm, fullDesc: event.target.value })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select className={fieldClass} value={projectForm.pole} onChange={event => setProjectForm({ ...projectForm, pole: event.target.value as Pole })}>
                <option>Dev & Cloud</option><option>IA & Data Science</option><option>Réseaux & Télécoms</option><option>Cybersécurité</option><option>Systèmes Embarqués</option>
              </select>
              <select className={fieldClass} value={projectForm.status} onChange={event => setProjectForm({ ...projectForm, status: event.target.value as ProjectStatus })}>
                <option>En R&D</option><option>Prototype</option><option>En production</option><option>Hackathon</option><option>Terminé</option>
              </select>
            </div>
            <select className={fieldClass} required value={projectForm.leadId} onChange={event => setProjectForm({ ...projectForm, leadId: event.target.value })}>
              <option value="">Choisir un responsable</option>
              {projectLeads.map(user => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}
            </select>
            <input className={fieldClass} placeholder="Technologies (séparées par des virgules)" value={projectForm.tags} onChange={event => setProjectForm({ ...projectForm, tags: event.target.value })} />
            <button disabled={!projectForm.leadId} className="min-h-[40px] px-4 rounded-lg bg-indigo-600 text-white text-xs font-semibold disabled:opacity-50">Publier le projet</button>
          </form>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Projets publiés ({projects.length})</h3>
            {projects.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500">Rien pour le moment.</div>
            ) : projects.map(project => (
              <article key={project.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{project.title}</div>
                <div className="mt-1 text-xs text-slate-500">{project.pole} · Responsable : {project.leadName} · {project.membersCount} membre(s)</div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'tasks' && canManageTasks && (
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <form onSubmit={submitTask} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Créer et attribuer une tâche</h3>
            {taskProjects.length === 0 ? <p className="text-xs text-slate-500">Aucun projet dont vous êtes responsable n’est disponible pour l’ajout de tâches.</p> : (
              <>
                <select required className={fieldClass} value={taskForm.projectId} onChange={event => setTaskForm({ ...taskForm, projectId: event.target.value, assignedToId: '' })}>
                  {taskProjects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
                </select>
                <input required maxLength={140} className={fieldClass} placeholder="Titre de la tâche" value={taskForm.title} onChange={event => setTaskForm({ ...taskForm, title: event.target.value })} />
                <textarea rows={2} className={fieldClass} placeholder="Description" value={taskForm.description} onChange={event => setTaskForm({ ...taskForm, description: event.target.value })} />
                <select required className={fieldClass} value={taskForm.assignedToId} onChange={event => setTaskForm({ ...taskForm, assignedToId: event.target.value })}>
                  {eligibleAssignees.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
                </select>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select className={fieldClass} value={taskForm.priority} onChange={event => setTaskForm({ ...taskForm, priority: event.target.value as TaskPriority })}>
                    <option>Basse</option><option>Moyenne</option><option>Haute</option><option>Urgente</option>
                  </select>
                  <input type="number" min="1" max="500" required className={fieldClass} value={taskForm.points} onChange={event => setTaskForm({ ...taskForm, points: Number(event.target.value) })} />
                  <input type="date" required className={fieldClass} value={taskForm.dueDate} onChange={event => setTaskForm({ ...taskForm, dueDate: event.target.value })} />
                </div>
                <button disabled={!eligibleAssignees.length} className="min-h-[40px] px-4 rounded-lg bg-indigo-600 text-white text-xs font-semibold disabled:opacity-50">Attribuer la tâche</button>
              </>
            )}
          </form>
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tâches créées ({tasks.length})</h3>
            {tasks.length === 0 ? <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500">Rien pour le moment.</div> : tasks.map(task => (
              <article key={task.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{task.title}</div>
                <div className="mt-1 text-xs text-slate-500">{task.projectTitle} · Attribuée à {task.assignedToName}</div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'events' && canManageEvents && (
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <form onSubmit={submitEvent} className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Créer un événement</h3>
            <input required maxLength={140} className={fieldClass} placeholder="Nom de l’événement" value={eventForm.title} onChange={event => setEventForm({ ...eventForm, title: event.target.value })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select className={fieldClass} value={eventForm.type} onChange={event => setEventForm({ ...eventForm, type: event.target.value as EventItem['type'] })}>
                <option>Atelier</option><option>Hackathon</option><option>Conférence</option><option>Assemblée</option>
              </select>
              <select className={fieldClass} value={eventForm.projectId} onChange={event => setEventForm({ ...eventForm, projectId: event.target.value })}>
                <option value="">Événement général</option>
                {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required className={fieldClass} placeholder="Date (ex. 15 juin 2026)" value={eventForm.date} onChange={event => setEventForm({ ...eventForm, date: event.target.value })} />
              <input required className={fieldClass} placeholder="Heure (ex. 09h00–12h00)" value={eventForm.time} onChange={event => setEventForm({ ...eventForm, time: event.target.value })} />
            </div>
            <input required className={fieldClass} placeholder="Lieu" value={eventForm.location} onChange={event => setEventForm({ ...eventForm, location: event.target.value })} />
            <textarea required rows={3} className={fieldClass} placeholder="Description" value={eventForm.description} onChange={event => setEventForm({ ...eventForm, description: event.target.value })} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input className={fieldClass} placeholder="Intervenant (facultatif)" value={eventForm.speaker} onChange={event => setEventForm({ ...eventForm, speaker: event.target.value })} />
              <input type="number" required min="1" max="10000" className={fieldClass} aria-label="Capacité" value={eventForm.capacity} onChange={event => setEventForm({ ...eventForm, capacity: Number(event.target.value) })} />
            </div>
            <button className="min-h-[40px] px-4 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Publier l’événement</button>
          </form>
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Événements publiés ({events.length})</h3>
            {events.length === 0 ? <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500">Rien pour le moment.</div> : events.map(item => (
              <article key={item.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</div>
                <div className="mt-1 text-xs text-slate-500">{item.date} · {item.registeredCount}/{item.capacity} places{item.projectId ? ` · ${projects.find(project => project.id === item.projectId)?.title || 'Projet'}` : ''}</div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'applications' && canManageProjects && (
        <section className="space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Demandes en attente ({pendingApplications.length})</h3>
          {pendingApplications.length === 0 ? <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-sm text-slate-500">Rien pour le moment.</div> : pendingApplications.map(application => (
            <article key={application.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{application.userName} · {application.projectTitle}</div>
                <div className="mt-1 text-xs text-slate-500">{application.email} · {application.createdAt}</div>
                {application.motivation && <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{application.motivation}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button onClick={() => void decideProjectApplication(application.id, 'rejected')} className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5"><XCircle className="w-4 h-4" />Refuser</button>
                <button onClick={() => void decideProjectApplication(application.id, 'accepted')} className="min-h-[38px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"><Check className="w-4 h-4" />Accepter</button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
};

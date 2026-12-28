import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Github, ExternalLink, ArrowRight, Send, Check } from 'lucide-react';

export const ProjectsShowcase: React.FC = () => {
  const {
    projects,
    candidatures,
    setSelectedProject,
    applyToProject,
    currentUser,
  } = useApp();

  const [selectedPole, setSelectedPole] = useState<string>('Tous');

  if (!currentUser) return null;

  const polesList: string[] = [
    'Tous',
    'Systèmes Embarqués',
    'Réseaux & Télécoms',
    'Dev & Cloud',
    'IA & Data Science',
    'Cybersécurité',
  ];

  const filteredProjects = selectedPole === 'Tous'
    ? projects
    : projects.filter(p => p.pole === selectedPole);

  const canApply = currentUser.role === 'membre' || currentUser.role === 'chef_projet';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            Projets du Club
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {filteredProjects.length} projet{filteredProjects.length > 1 ? 's' : ''} · Consultez les fiches et demandez à rejoindre une équipe.
          </p>
        </div>

      </div>

      {/* Filter Controls */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {polesList.map(pole => {
          const isSelected = selectedPole === pole;
          return (
            <button
              key={pole}
              onClick={() => setSelectedPole(pole)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {pole}
            </button>
          );
        })}
      </div>

      {/* Projects Grid */}
      {filteredProjects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          Rien pour le moment.
        </div>
      ) : <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
        {filteredProjects.map(project => {
          const application = candidatures.find(c => c.projectId === project.id);
          const hasApplied = Boolean(application);
          const applicationLabel = application?.status === 'accepted'
            ? 'Membre du projet'
            : application?.status === 'rejected'
            ? 'Candidature refusée'
            : 'En attente';

          return (
            <article
              key={project.id}
              className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col justify-between transition-colors hover:border-slate-300 dark:hover:border-slate-700"
            >
              <div
                onClick={() => setSelectedProject(project)}
                className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <img
                  src={project.image}
                  alt={project.title}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono mb-1.5">
                    <span>{project.pole}</span>
                    <span aria-hidden="true">·</span>
                    <span>{project.status}</span>
                  </div>

                  <button
                    onClick={() => setSelectedProject(project)}
                    className="text-left w-full"
                  >
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors line-clamp-1">
                      {project.title}
                    </h3>
                  </button>

                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {project.shortDesc}
                  </p>

                  <div className="mt-3 text-[11px] text-slate-500 font-mono truncate">
                    Lead : {project.leadName} · {project.membersCount} membres
                  </div>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-slate-500">Avancement</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                      {project.progress}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 dark:bg-indigo-500 rounded-full"
                      style={{ width: `${project.progress}%` }}
                    />
                  </div>

                  <div className="mt-3.5 flex items-center justify-between gap-2">
                    <button
                      onClick={() => setSelectedProject(project)}
                      className="min-h-[36px] text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                    >
                      <span>Ouvrir fiche</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center gap-1.5">
                      {canApply && project.leadId !== currentUser.id && (
                        <button
                          onClick={() => applyToProject(project.id)}
                          disabled={hasApplied}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                            hasApplied
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 cursor-default'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-indigo-600 hover:text-white'
                          }`}
                        >
                          {hasApplied ? <Check className="w-3 h-3" /> : <Send className="w-3 h-3" />}
                          <span>{hasApplied ? applicationLabel : 'Candidater'}</span>
                        </button>
                      )}

                      {project.githubUrl && (
                        <a
                          href={project.githubUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white"
                          title="GitHub"
                        >
                          <Github className="w-4 h-4" />
                        </a>
                      )}
                      {project.demoUrl && (
                        <a
                          href={project.demoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white"
                          title="Démo"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>}
    </div>
  );
};

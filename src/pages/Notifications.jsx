import { useEffect, useState } from 'react';
import axios from '../lib/axios';
import DashboardLayout from '../components/layout/DashboardLayout';
import { Bell, BellRing, CheckCircle2, Clock, Info, Save, Smartphone } from 'lucide-react';
import { useNotificationStore } from '../stores/useNotificationStore';

const DEFAULT_PREFERENCES = {
    projectEnabled: true,
    eventEnabled: true,
    projectTitleTemplate: 'Nouveau projet proposé',
    projectMessageTemplate: 'Le projet « {title} » vient d’être proposé.',
    eventTitleTemplate: 'Nouvel événement',
    eventMessageTemplate: 'L’événement « {title} » est prévu le {date}.',
};

function decodeApplicationServerKey(value) {
    const padding = '='.repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(window.atob(base64), character => character.charCodeAt(0));
}

export default function Notifications() {
    const addToast = useNotificationStore(state => state.addToast);
    const { clearUnread, decrementUnread, fetchUnreadCount } = useNotificationStore();
    const [notifications, setNotifications] = useState([]);
    const [nonLues, setNonLues] = useState(0);
    const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
    const [pushConfigured, setPushConfigured] = useState(false);
    const [pushSubscribed, setPushSubscribed] = useState(false);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [savingPreferences, setSavingPreferences] = useState(false);
    const [pushLoading, setPushLoading] = useState(false);

    const fetchNotifications = async () => {
        try {
            const [notifsRes, countRes, preferencesRes, pushConfigRes] = await Promise.all([
                axios.get('/notifications'),
                axios.get('/notifications/non-lues'),
                axios.get('/notifications/preferences'),
                axios.get('/notifications/push-config'),
            ]);
            setNotifications(notifsRes.data.data || []);
            setNonLues(countRes.data.count || 0);
            setPreferences({ ...DEFAULT_PREFERENCES, ...preferencesRes.data.data });
            setPushConfigured(pushConfigRes.data.configured === true);
            if ('serviceWorker' in navigator && 'PushManager' in window) {
                navigator.serviceWorker.ready
                    .then(registration => registration.pushManager.getSubscription())
                    .then(subscription => setPushSubscribed(Boolean(subscription)))
                    .catch(err => console.error('Erreur lors de la lecture de l’abonnement push', err));
            }
        } catch (err) {
            console.error('Erreur lors du chargement des notifications', err);
            addToast("Impossible de charger les notifications.", 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchNotifications();
        fetchUnreadCount();
    }, []);

    const updatePreference = (field, value) => {
        setPreferences(current => ({ ...current, [field]: value }));
    };

    const handleSavePreferences = async (event) => {
        event.preventDefault();
        setSavingPreferences(true);
        try {
            const response = await axios.put('/notifications/preferences', preferences);
            setPreferences({ ...DEFAULT_PREFERENCES, ...response.data.data });
            addToast('Préférences enregistrées.', 'success');
        } catch (err) {
            console.error('Erreur lors de l’enregistrement des préférences', err);
            addToast("Impossible d’enregistrer vos préférences.", 'error');
        } finally {
            setSavingPreferences(false);
        }
    };

    const handlePushToggle = async () => {
        setPushLoading(true);
        try {
            const nextEnabled = !pushSubscribed;

            if (nextEnabled) {
                if (
                    !pushConfigured ||
                    !window.isSecureContext ||
                    !('serviceWorker' in navigator) ||
                    !('Notification' in window) ||
                    !('PushManager' in window)
                ) {
                    throw new Error('Les notifications push ne sont pas configurées ou prises en charge sur cet appareil.');
                }

                let permission = Notification.permission;
                if (permission === 'default') permission = await Notification.requestPermission();
                if (permission !== 'granted') {
                    throw new Error('Autorisez les notifications dans les réglages de votre navigateur.');
                }

                const registration = await navigator.serviceWorker.ready;
                const configResponse = await axios.get('/notifications/push-config');
                const subscription = await registration.pushManager.getSubscription();
                const activeSubscription = subscription || await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: decodeApplicationServerKey(configResponse.data.publicKey),
                });
                const serialized = activeSubscription.toJSON();
                await axios.post('/notifications/push-subscriptions', {
                    endpoint: activeSubscription.endpoint,
                    keys: serialized.keys,
                });
            } else if ('serviceWorker' in navigator && 'PushManager' in window) {
                const registration = await navigator.serviceWorker.ready;
                const subscription = await registration.pushManager.getSubscription();
                if (subscription) {
                    await axios.delete('/notifications/push-subscriptions', {
                        data: { endpoint: subscription.endpoint },
                    });
                    await subscription.unsubscribe();
                }
            }

            setPushSubscribed(nextEnabled);
            addToast(nextEnabled ? 'Notifications sur cet appareil activées.' : 'Notifications sur cet appareil désactivées.', 'success');
        } catch (err) {
            console.error('Erreur lors du réglage des notifications push', err);
            addToast(err.message || "Impossible de modifier les notifications de cet appareil.", 'error');
        } finally {
            setPushLoading(false);
        }
    };

    const handleToutLire = async () => {
        setActionLoading(true);
        try {
            await axios.put('/notifications/tout-lire');
            setNotifications(current => current.map(notification => ({
                ...notification,
                readAt: notification.readAt || new Date().toISOString(),
            })));
            setNonLues(0);
            clearUnread();
        } catch (err) {
            console.error('Erreur lors de la mise à jour des notifications', err);
            addToast("Erreur lors de la mise à jour des notifications.", 'error');
        } finally {
            setActionLoading(false);
        }
    };

    const handleLireUne = async (notification) => {
        if (notification.readAt) return;
        const previousNotifications = notifications;
        setNotifications(current => current.map(item =>
            item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item
        ));
        setNonLues(count => Math.max(0, count - 1));
        decrementUnread();

        try {
            await axios.put(`/notifications/${encodeURIComponent(notification.id)}/lire`);
        } catch (err) {
            console.error('Erreur lors de la lecture de la notification', err);
            setNotifications(previousNotifications);
            setNonLues(count => count + 1);
            fetchUnreadCount();
            addToast("Impossible de marquer cette notification comme lue.", 'error');
        }
    };

    const formatDate = (dateString) => {
        if (!dateString) return '';
        const date = new Date(dateString);
        return date.toLocaleDateString() + ' à ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    return (
        <DashboardLayout title="Notifications">
            <div className="max-w-3xl mx-auto space-y-6">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/[0.02] backdrop-blur-md p-5 rounded-xl border shadow-sm">
                    <div className="flex items-center">
                        <div className="relative">
                            <Bell className="w-8 h-8 text-indigo-600 mr-4" />
                            {nonLues > 0 && (
                                <span className="absolute top-0 right-3 -mt-1 -mr-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 ring-2 ring-white text-[10px] font-bold text-white">
                                    {nonLues}
                                </span>
                            )}
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-white">Centre de notifications</h1>
                            <p className="text-slate-400 text-sm">Vous avez {nonLues} notification{nonLues > 1 ? 's' : ''} non lue{nonLues > 1 ? 's' : ''}</p>
                        </div>
                    </div>
                    <button
                        onClick={handleToutLire}
                        disabled={nonLues === 0 || actionLoading}
                        className="flex items-center px-4 py-2 bg-white/[0.02] hover:bg-gray-200 text-slate-300 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
                    >
                        {actionLoading ? <Clock className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
                        Tout marquer comme lu
                    </button>
                </div>

                <form onSubmit={handleSavePreferences} className="space-y-5 rounded-xl border border-white/10 bg-white/[0.02] p-5">
                    <div>
                        <h2 className="text-lg font-semibold text-white">Préférences personnalisées</h2>
                        <p className="mt-1 text-sm text-slate-400">Choisissez les alertes et adaptez leur titre et leur message.</p>
                    </div>

                    <label className="flex items-center gap-3 text-sm text-slate-200">
                        <input
                            type="checkbox"
                            checked={preferences.projectEnabled}
                            onChange={event => updatePreference('projectEnabled', event.target.checked)}
                            className="h-4 w-4 accent-indigo-500"
                        />
                        Recevoir une notification lorsqu’un nouveau projet est proposé
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <input
                            value={preferences.projectTitleTemplate}
                            onChange={event => updatePreference('projectTitleTemplate', event.target.value)}
                            maxLength={120}
                            aria-label="Titre des notifications de projet"
                            className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                        />
                        <textarea
                            value={preferences.projectMessageTemplate}
                            onChange={event => updatePreference('projectMessageTemplate', event.target.value)}
                            maxLength={400}
                            aria-label="Message des notifications de projet"
                            rows={2}
                            className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                        />
                    </div>

                    <label className="flex items-center gap-3 text-sm text-slate-200">
                        <input
                            type="checkbox"
                            checked={preferences.eventEnabled}
                            onChange={event => updatePreference('eventEnabled', event.target.checked)}
                            className="h-4 w-4 accent-indigo-500"
                        />
                        Recevoir une notification lorsqu’un nouvel événement est créé
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <input
                            value={preferences.eventTitleTemplate}
                            onChange={event => updatePreference('eventTitleTemplate', event.target.value)}
                            maxLength={120}
                            aria-label="Titre des notifications d’événement"
                            className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                        />
                        <textarea
                            value={preferences.eventMessageTemplate}
                            onChange={event => updatePreference('eventMessageTemplate', event.target.value)}
                            maxLength={400}
                            aria-label="Message des notifications d’événement"
                            rows={2}
                            className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                        />
                    </div>
                    <p className="text-xs text-slate-500">Variables disponibles dans les messages : {'{title}'} et {'{date}'} (pour les événements).</p>
                    <button
                        type="submit"
                        disabled={savingPreferences}
                        className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                        <Save className="h-4 w-4" />
                        {savingPreferences ? 'Enregistrement…' : 'Enregistrer mes préférences'}
                    </button>

                    <div className="border-t border-white/10 pt-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-3">
                                <Smartphone className="mt-0.5 h-5 w-5 text-indigo-400" />
                                <div>
                                    <h3 className="text-sm font-semibold text-white">Notifications sur cet appareil</h3>
                                    <p className="mt-1 text-xs text-slate-400">
                                        {pushConfigured
                                            ? 'Autorisez les notifications du navigateur pour les recevoir même lorsque le site est fermé.'
                                            : 'Le serveur doit être configuré avec ses clés VAPID pour activer les notifications push.'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={handlePushToggle}
                                disabled={pushLoading || (!pushConfigured && !pushSubscribed)}
                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-indigo-400/30 px-4 py-2 text-sm font-medium text-indigo-200 hover:bg-indigo-500/10 disabled:opacity-50"
                            >
                                <BellRing className="h-4 w-4" />
                                {pushLoading ? 'Mise à jour…' : pushSubscribed ? 'Désactiver sur cet appareil' : 'Activer sur cet appareil'}
                            </button>
                        </div>
                    </div>
                </form>

                {loading ? (
                    <div className="flex justify-center py-12">
                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
                    </div>
                ) : notifications.length === 0 ? (
                    <div className="bg-white/[0.01] border-2 border-dashed border-white/10 rounded-xl p-16 text-center text-slate-400">
                        <Bell className="w-12 h-12 mx-auto mb-4 text-gray-300" />
                        <p className="text-lg font-medium">Vous n'avez aucune notification.</p>
                    </div>
                ) : (
                    <div className="bg-white/[0.02] backdrop-blur-md rounded-xl border shadow-sm divide-y divide-gray-100">
                        {notifications.map(notification => {
                            const isUnread = !notification.readAt;
                            return (
                                <div
                                    key={notification.id}
                                    onClick={() => isUnread && handleLireUne(notification)}
                                    className={`p-5 flex items-start transition-colors ${isUnread ? 'bg-indigo-500/10 cursor-pointer hover:bg-indigo-500/15' : 'bg-white/[0.02]'}`}
                                >
                                    <div className={`mt-1 mr-4 rounded-full p-2 ${isUnread ? 'bg-indigo-500/20 text-indigo-400' : 'bg-white/[0.02] text-slate-400'}`}>
                                        <Info className="w-5 h-5" />
                                    </div>
                                    <div className="flex-1">
                                        <div className="flex justify-between items-start mb-1">
                                            <h4 className={`text-base ${isUnread ? 'font-bold text-white' : 'font-medium text-slate-300'}`}>
                                                {notification.title || 'Notification'}
                                            </h4>
                                            <span className="text-xs text-slate-400 whitespace-nowrap ml-4 flex items-center">
                                                <Clock className="w-3 h-3 mr-1" />
                                                {formatDate(notification.createdAt)}
                                            </span>
                                        </div>
                                        <p className={`text-sm ${isUnread ? 'text-white' : 'text-slate-400'}`}>
                                            {notification.message || 'Aucun détail fourni.'}
                                        </p>
                                    </div>
                                    {isUnread && <span className="ml-4 mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-indigo-600" />}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </DashboardLayout>
    );
}

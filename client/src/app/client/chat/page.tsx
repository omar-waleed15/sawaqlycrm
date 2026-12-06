'use client';

import { useEffect, useState, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { useLanguage } from '@/lib/i18n';
import { clientChatApi, request } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Loader2, Send, MessageSquare, ShieldAlert, Sparkles } from 'lucide-react';

interface PortalData {
  client: {
    id: string;
    name: string;
    company: string;
  };
}

interface Message {
  id: string;
  client_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  sender: {
    id: string;
    name: string;
    email: string;
    avatar_url: string | null;
    role: string;
  };
}

export default function ClientPortalChatPage() {
  const { user } = useAuth();
  const { t, locale } = useLanguage();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // State
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientName, setClientName] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  
  // Loading states
  const [loadingPortal, setLoadingPortal] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // 1. Fetch Client Profile details on mount to get client_id
  useEffect(() => {
    request<PortalData>('/clients/portal/data')
      .then((res: PortalData) => {
        if (res.client?.id) {
          setClientId(res.client.id);
          setClientName(res.client.name);
        } else {
          setError('Failed to resolve client identity profile.');
        }
      })
      .catch((err: any) => {
        setError(err.message || 'Failed to load client details');
      })
      .finally(() => {
        setLoadingPortal(false);
      });
  }, []);

  // 2. Load and Poll messages once clientId is obtained
  useEffect(() => {
    if (!clientId) return;

    fetchMessages(clientId, false);

    const handleClientMessage = () => {
      fetchMessages(clientId, true);
    };

    window.addEventListener('app-client-message', handleClientMessage);
    return () => window.removeEventListener('app-client-message', handleClientMessage);
  }, [clientId]);

  // Scroll to bottom when messages update
  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const fetchMessages = async (id: string, isSilent = false) => {
    if (!isSilent) setLoadingMessages(true);
    try {
      const res = await clientChatApi.listMessages(id);
      setMessages(res.messages || []);
    } catch (err) {
      console.error('Failed to load portal chat messages:', err);
    } finally {
      if (!isSilent) setLoadingMessages(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId || !newMessage.trim() || sending) return;

    const text = newMessage.trim();
    setNewMessage('');
    setSending(true);

    try {
      const res = await clientChatApi.sendMessage(clientId, text);
      setMessages(prev => [...prev, res.message]);
    } catch (err) {
      console.error('Failed to send message:', err);
    } finally {
      setSending(false);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const getInitials = (name: string) =>
    name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  const formatMessageTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString(locale === 'ar' ? 'ar-EG' : 'en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  if (loadingPortal) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[300px]">
        <Loader2 className="size-8 text-[#1D61E7] animate-spin mb-2" />
        <span className="text-xs text-slate-500 font-mono uppercase tracking-widest">{t('common.loading')}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center select-none font-sans">
        <div className="max-w-md bg-rose-50 border border-rose-200 text-rose-600 rounded-2xl p-6 flex flex-col items-center gap-3">
          <ShieldAlert className="size-10 text-rose-500 shrink-0" />
          <h2 className="text-sm font-bold uppercase tracking-wider">Error Encountered</h2>
          <p className="text-xs text-rose-600/90 leading-relaxed font-semibold">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 text-foreground text-start font-sans" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      {/* Header */}
      <div className="border-b border-border pb-5 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {locale === 'ar' ? 'الدردشة المباشرة' : 'Direct Agency Chat'}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {locale === 'ar' ? 'تواصل مباشرة مع فريق الإدارة وقادة حسابك' : 'Message directly with our management, team leaders, and account managers'}
          </p>
        </div>
      </div>

      {/* Main Chat Container */}
      <div className="flex flex-col h-[calc(100vh-240px)] border border-border bg-card rounded-[16px] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        {/* Chat Header info */}
        <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="size-9 rounded-full bg-[#0F172A] dark:bg-[#1D61E7] text-[#FFD200] dark:text-white flex items-center justify-center shrink-0">
              <MessageSquare className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground leading-snug">{locale === 'ar' ? 'فريق إدارة سوقلي' : 'Sawaqly Support Team'}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {locale === 'ar' ? 'الرد عادة في بضع دقائق' : 'Typically replies within a few minutes'}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 rounded-full px-2.5 py-0.5">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {locale === 'ar' ? 'متصل' : 'Online'}
          </span>
        </div>

        {/* Message Thread Scroll Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-muted/15">
          {loadingMessages ? (
            <div className="flex flex-col items-center justify-center h-full gap-2">
              <Loader2 className="size-6 animate-spin text-[#1D61E7]" />
              <span className="text-xs text-muted-foreground">{t('common.loading')}</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-center p-8">
              <div className="size-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                <MessageSquare className="size-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-foreground">{locale === 'ar' ? 'أهلاً بك في الدردشة!' : 'Welcome to Support Chat!'}</h4>
                <p className="text-xs text-muted-foreground mt-1 max-w-[300px] leading-relaxed">
                  {locale === 'ar' ? 'اكتب أول رسالة لبدء التحدث مع فريق إدارة حسابك.' : 'Send your first message to start talking with our account managers and agency leadership.'}
                </p>
              </div>
            </div>
          ) : (
            messages.map(msg => {
              const isMe = msg.sender_id === user?.id;
              const isClientSender = msg.sender.role === 'client';

              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 max-w-[75%] ${isMe ? 'ms-auto flex-row-reverse text-end' : 'me-auto flex-row text-start'}`}
                >
                  <Avatar className="size-8 border border-border shrink-0">
                    {msg.sender.avatar_url && (
                      <AvatarImage src={msg.sender.avatar_url} alt={msg.sender.name} />
                    )}
                    <AvatarFallback className={isMe ? 'bg-[#0F172A] text-white text-[10px] font-bold' : 'bg-[#1D61E7] text-white text-[10px] font-bold'}>
                      {getInitials(msg.sender.name)}
                    </AvatarFallback>
                  </Avatar>

                  <div className="space-y-1">
                    <div className={`flex items-center gap-1.5 flex-wrap ${isMe ? 'justify-end' : 'justify-start'}`}>
                      <span className="text-xs font-semibold text-foreground">{msg.sender.name}</span>
                      {!isClientSender && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-muted text-muted-foreground capitalize font-medium border-border">
                          {msg.sender.role === 'owner' ? 'Admin' : msg.sender.role === 'team_leader' ? 'Leader' : 'Account Manager'}
                        </Badge>
                      )}
                    </div>

                    <div className={`p-3.5 rounded-2xl text-xs break-words border ${
                      isMe
                        ? 'bg-[#1D61E7] text-white border-[#1D61E7] rounded-se-none'
                        : 'bg-card border-border text-foreground rounded-ss-none'
                    }`}>
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                      <span className={`text-[10px] block mt-1.5 tabular-nums ${isMe ? 'text-blue-100' : 'text-muted-foreground'}`}>
                        {formatMessageTime(msg.created_at)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input area */}
        <form onSubmit={handleSendMessage} className="p-4 border-t border-border bg-card flex gap-3 items-center">
          <Input
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder={locale === 'ar' ? 'اكتب رسالة هنا...' : 'Type message here...'}
            className="flex-1 text-xs h-10 px-4 rounded-[10px]"
          />
          <Button type="submit" disabled={!newMessage.trim() || sending} className="h-10 px-5 flex items-center gap-1.5 bg-[#1D61E7] hover:bg-[#1553c7] text-white">
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4 rtl:rotate-180" />}
            <span className="text-xs font-semibold">{locale === 'ar' ? 'إرسال' : 'Send'}</span>
          </Button>
        </form>
      </div>
    </div>
  );
}

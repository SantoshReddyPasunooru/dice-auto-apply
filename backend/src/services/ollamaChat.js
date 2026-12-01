import {timed} from './applicationPerformance.js';
import '../config/index.js';
import {withModelRequestGate,retryAfterMilliseconds} from './modelRequestGate.js';

const DEFAULT_OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';
const DEFAULT_OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || 'qwen/qwen-2.5-7b-instruct';
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek/deepseek-chat';
const OLLAMA_DEEPSEEK_MODEL = process.env.OLLAMA_DEEPSEEK_MODEL || 'deepseek-r1:7b';

export async function chatOllama({
  messages,
  apiKey = process.env.OPENROUTER_API_KEY,
  model,
  host = DEFAULT_OLLAMA_HOST,
  fetchImpl = fetch,
  maxTokens = 400,
  responseFormat,
} = {}) {
  if (apiKey) {
    return chatOpenRouter({
      messages,
      apiKey,
      model: model || OPENROUTER_MODEL,
      fetchImpl,
      maxTokens,
      responseFormat,
    });
  }
  return chatLocalOllama({
    messages,
    model: model || DEFAULT_OLLAMA_MODEL,
    host,
    fetchImpl,
    maxTokens,
    responseFormat,
  });
}

export async function chatDeepSeek({
  messages,
  apiKey = process.env.OPENROUTER_API_KEY,
  model,
  host = DEFAULT_OLLAMA_HOST,
  fetchImpl = fetch,
  maxTokens = 400,
} = {}) {
  if (apiKey) {
    return chatOllama({
      messages,
      apiKey,
      model: model || DEEPSEEK_MODEL,
      host,
      fetchImpl,
      maxTokens,
    });
  }
  return chatOllama({
    messages,
    model: model || OLLAMA_DEEPSEEK_MODEL,
    host,
    fetchImpl,
    maxTokens,
  });
}

async function chatOpenRouter({ messages, apiKey, model, fetchImpl, maxTokens = 400, responseFormat }) {
  return withModelRequestGate(apiKey,async ({cooldown,sleep,reserveRetry})=>{
  for(let attempt=0;attempt<3;attempt++){
  if(attempt>0)await reserveRetry();
  const response = await timed('model.network',()=>fetchImpl(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:5173',
      'X-Title': 'Dice Auto Apply',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0,
      max_tokens: maxTokens,
      ...(responseFormat ? {response_format:responseFormat,provider:{require_parameters:true}} : {}),
    }),
  }));
  if (!response.ok) {
    if(response.status===429){
      const wait=retryAfterMilliseconds(response.headers?.get?.('retry-after')) ?? (5000*2**attempt+Math.floor(Math.random()*1000));
      await cooldown(wait,true);
      if(attempt<2 && wait<=30000){await sleep(wait);continue;}
      throw Object.assign(new Error('AI provider rate limit (429). Automatic retries exhausted or provider cooldown is long. Retry this task after '+new Date(Date.now()+wait).toISOString()+'. Employer credentials are unaffected.'),{status:429,code:'MODEL_RATE_LIMIT',retryAfterMs:wait});
    }
    // Confirmed live: a bare status code here ("OpenRouter chat failed: 400") gave no way
    // to tell a malformed request apart from a model-specific rejection without re-
    // instrumenting this file from scratch every time -- OpenRouter's own error body
    // names the actual reason (e.g. "model does not support image inputs", an invalid
    // param). Safe to surface: it's the provider's own error text, never request content.
    let detail='';try{detail=(await response.text()).slice(0,500);}catch{/* best effort */}
    throw Object.assign(new Error(`OpenRouter chat failed: ${response.status}${detail?` -- ${detail}`:''}`),{status:response.status});
  }
  const data = await response.json();
  return {
    ...(data.usage ? {usage:data.usage} : {}),
    finish_reason:data?.choices?.[0]?.finish_reason,
    message: {
      content: data?.choices?.[0]?.message?.content || '',
    },
  };
  }
  },{estimatedTokens:maxTokens+messages.reduce((sum,message)=>sum+(typeof message.content==='string'?Math.ceil(message.content.length/3):(message.content||[]).reduce((count,item)=>count+(item.type==='image_url'?2048:Math.ceil((item.text||'').length/3)),0)),0)});
}

async function chatLocalOllama({ messages, model, host, fetchImpl, maxTokens = 400, responseFormat }) {
  const response = await fetchImpl(`${host}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      ...(responseFormat ? {format:responseFormat.json_schema.schema} : {}),
      keep_alive: '30m',
      options: { temperature: 0, num_predict: maxTokens },
    }),
  });
  if (!response.ok) {
    throw new Error(`Ollama chat failed: ${response.status}`);
  }
  return response.json();
}

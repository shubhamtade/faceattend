# FaceAttend API Contract (v1)

Backend: FastAPI at `http://127.0.0.1:8000`. All routes under `/api`. Frontend (Vite dev) proxies `/api` (incl. WebSocket) to port 8000. In production the backend serves `frontend/dist` at `/`, so the frontend must always use **relative** URLs (`/api/...`) and build the WS URL from `window.location` (`ws(s)://host/api/ws/live`).

Auth: `Authorization: Bearer <JWT>` on every route except `/api/health`, `/api/setup`, `/api/auth/login`. Download routes and the WebSocket also accept `?token=<JWT>`.
Errors: non-2xx with JSON `{ "detail": "message" }`. 401 → frontend clears token and goes to login.
Roles: `admin` (everything), `operator` (people, enrollment, attendance, reports, exports), `viewer` (dashboard + reports only).
All ids are strings. Datetimes are ISO strings (local time with offset). Dates `YYYY-MM-DD`.

## System / auth
| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | /api/health | – | `{status:"ok", setup_complete:bool, version, models:{detector, recognizer}, db:"ok"}` |
| POST | /api/setup | `{org_name, timezone, admin_name, admin_username, admin_password, consent_text, first_group?:{name, mode}}` | `{ok:true}` (only works once) |
| POST | /api/auth/login | `{username, password}` | `{token, user:{id,name,username,role}}` |
| GET | /api/auth/me | – | `{id,name,username,role}` |
| GET | /api/users | admin | `[{id,name,username,role,active,last_login}]` |
| POST | /api/users | `{name,username,password,role}` | user |
| PATCH | /api/users/{id} | `{name?,password?,role?,active?}` | user |
| DELETE | /api/users/{id} | – | `{ok}` |
| GET | /api/org | – | `{name, timezone, consent_text, consent_version, logo?}` |
| PUT | /api/org | `{name?, timezone?, consent_text?}` (changing consent_text bumps version) | org |

## Groups
Group object:
```json
{ "id":"..", "name":"Class 10B", "type":"class|department", "mode":"class|shift|event",
  "rules": { "grace_min":10, "cooldown_sec":120, "half_day_after_min":120, "checkout_min_gap_min":30,
             "window_before_min":15, "window_after_min":30, "strict":false },
  "schedules": [ { "weekday":0, "start":"09:00", "end":"10:00", "label":"Period 1" } ],
  "people_count": 12 }
```
weekday: 0=Monday … 6=Sunday.
| GET | /api/groups | – | `[group]` |
| POST | /api/groups | group without id (rules/schedules optional → defaults) | group |
| PATCH | /api/groups/{id} | partial group | group |
| DELETE | /api/groups/{id} | – | `{ok}` |

## People
Person object:
```json
{ "id":"..", "code":"10B-17", "name":"Priya Sharma", "group_id":"..", "group_name":"Class 10B",
  "phone":"", "email":"", "notes":"", "active":true, "enrolled":true, "sample_count":6,
  "has_consent":true, "consent": {"signer_name":"..","given_by":"self","given_at":"..","text_version":1} | null,
  "thumbnail":"data:image/jpeg;base64,..." | null, "created_at":".." }
```
| GET | /api/people | `?q=&group_id=&enrolled=true|false` | `[person]` |
| POST | /api/people | `{code,name,group_id,phone?,email?,notes?}` | person |
| GET | /api/people/{id} | – | person |
| PATCH | /api/people/{id} | partial | person |
| DELETE | /api/people/{id} | – | `{ok}` |
| POST | /api/people/import | multipart `file` (.csv/.xlsx; columns: code,name,group,phone,email) | `{created, skipped, errors:[str]}` |
| POST | /api/people/{id}/consent | `{signer_name, given_by:"self|guardian"}` | person |
| DELETE | /api/people/{id}/consent | – (withdraw: also deletes face data) | person |
| POST | /api/people/{id}/enroll/sample | `{image:"data:image/jpeg;base64,..."}` (needs consent) | `{accepted:bool, reason?:str, hint?:str, sample_count:int, target:8, box?:[x,y,w,h]}` |
| POST | /api/people/{id}/enroll/finish | – | `{ok, sample_count, duplicate_of?:{id,name,score}}` |
| DELETE | /api/people/{id}/face | – | person |
| POST | /api/people/{id}/test | `{image}` | `{match:bool, score:float, matched_person?:{id,name}, hint?:str}` |

Enrollment UI: capture a webcam frame every ~700 ms, POST it to `/enroll/sample` until `sample_count >= target`, show `hint` to user, then call `/enroll/finish`.

## Live attendance (WebSocket)
`/api/ws/live?token=JWT&group_id=<optional>`

Client → server (send ~5 frames/s, 640px wide JPEG, quality 0.7, NOT mirrored):
```json
{ "type":"frame", "image":"data:image/jpeg;base64,..." }
```
Server → client, after every frame:
```json
{ "type":"faces", "width":640, "height":480, "faces":[{"box":[212,140,180,180],"state":"matching|confirmed|unknown|spoof"}], "hint":"Move closer" | null }
```
Server → client when a decision is made:
```json
{ "type":"result", "status":"marked|late|already|checked_out|spoof_suspected|unknown|no_session|not_in_group",
  "person":{"id":"..","name":"Priya Sharma","code":"10B-17","group_name":"..","thumbnail":".."} | null,
  "action":"check_in|check_out|null", "time":"2026-11-29T09:02:11+05:30", "score":0.61, "liveness":0.97,
  "message":"Priya Sharma — Check-in 09:02" }
```
Colors: marked=green, already=blue, late=amber, checked_out=teal, spoof_suspected=red, unknown/no_session/not_in_group=grey. Result card shows 3s then fades. Preview video is mirrored with CSS; boxes must be mirrored too.

## Attendance
Record: `{id, person_id, person_name, person_code, group_id, group_name, date, session_label, check_in_at, check_out_at, status:"present|late|half_day|absent|leave|unscheduled", method:"face|manual", score, liveness}`
| GET | /api/attendance | `?date=&group_id=` | `[record]` |
| POST | /api/attendance/manual | `{person_id, date, status, reason}` | record |
| PATCH | /api/attendance/{id} | `{status, reason}` (reason required) | record |
| POST | /api/attendance/close-day | `{date, group_id?}` → absentees marked | `{absent_marked:int}` |

## Dashboard
GET /api/dashboard → `{date, totals:{people, enrolled, present, late, absent, not_marked}, groups:[{id,name,total,present,late,absent}], recent:[record x10], last_backup:iso|null, week:[{date, present, late, absent}] (last 7 days), hourly:[{hour:"06:00", count}] (06–21h today), outcomes:{marked, already, unknown, spoof} (today's recognition log), attendance_rate:float (% of active people present or late today), org_name, engine:{ready, templates, liveness:"heuristic|onnx"}}`

## Reports
| GET | /api/reports/daily | `?date=&group_id=` | `{date, rows:[{person_id,code,name,group_name,status,check_in_at,check_out_at,method}]}` (status "not_marked" if none) |
| GET | /api/reports/monthly | `?month=YYYY-MM&group_id=` | `{month, days:["YYYY-MM-DD"...], rows:[{person_id,code,name,group_name,present,late,absent,half_day,leave,percent, days:{"YYYY-MM-DD":"P|L|A|H|LV|"}}]}` |
| GET | /api/reports/late | `?from=&to=&group_id=` | `{rows:[{date,code,name,group_name,check_in_at}]}` |
| GET | /api/reports/absent | `?from=&to=&group_id=` | `{rows:[{date,code,name,group_name}]}` |
| GET | /api/reports/corrections | `?from=&to=` | `{rows:[{at,person_name,old_value,new_value,reason,by_user}]}` |
| GET | /api/export | `?report=daily|monthly|late|absent&format=xlsx|csv|pdf&token=..&(same filters)` | file download |

## Settings (recognition)
GET/PUT /api/settings → `{preset:"strict|balanced|lenient", match_threshold:0.40, second_best_gap:0.05, vote_window:5, vote_needed:3, min_face_px:80, det_score:0.8, liveness_enabled:true, liveness_threshold:0.35, cooldown_sec:120, save_unknown:false, language:"en|hi", blur_min:40}` (preset thresholds: strict 0.45, balanced 0.40, lenient 0.363)

## Audit / backup
| GET | /api/audit | `?limit=200` | `[{id,at,user_name,action,entity,entity_id,details}]` |
| POST | /api/backup | `{passphrase}` | file download `faceattend-YYYYMMDD-HHMM.fab` |
| POST | /api/restore | multipart `file`, form field `passphrase` | `{ok, restored:{collection:count}}` |

## AI assistant (Senior Developer + specialist agents)
Providers are OpenAI-compatible (`/chat/completions`): `nvidia` (default `https://integrate.api.nvidia.com/v1`), `ollama` (`http://localhost:11434/v1`), `vllm` (`http://localhost:8001/v1`).
| GET | /api/ai/config | admin | `{provider, temperature, max_tokens, providers:{nvidia:{base_url, model, api_key_set:bool}, ollama:{...}, vllm:{...}}}` |
| PUT | /api/ai/config | `{provider?, temperature?, max_tokens?, providers?:{nvidia?:{base_url?, model?, api_key?}}}` (api_key omitted/empty = keep) | config |
| POST | /api/ai/test | `{provider?}` | `{ok:bool, reply?:str, error?:str, latency_ms}` |
| GET | /api/ai/models | `?provider=` | `{models:[str], error?}` |
| GET | /api/ai/agents | – | `[{key,name,title,description,is_lead:bool,interactions:int,memory:[{id,text,source:"auto|manual",created_at}]}]` |
| POST | /api/ai/agents/{key}/memory | `{text}` | agent |
| DELETE | /api/ai/agents/{key}/memory/{mem_id} | – | agent |
| GET | /api/ai/chats | – | `[{id,title,updated_at,message_count}]` |
| POST | /api/ai/chats | `{title?}` | `{id,title,messages:[],summary:""}` |
| GET | /api/ai/chats/{id} | – | `{id,title,summary,messages:[{role:"user|assistant",content,agent?:"senior",consulted?:[{key,name,answer}],memory_updates?:[{agent,text}],created_at}]}` |
| DELETE | /api/ai/chats/{id} | – | `{ok}` |
| POST | /api/ai/chats/{id}/message | `{content}` (may take 10–60 s) | `{message: <assistant message object as above>, title}` |

Agent keys: `senior` (Senior Developer, lead), `vision` (Computer Vision Specialist), `attendance` (Attendance Rules Specialist), `data` (Database & Security Specialist), `reports` (Reports & Analytics Specialist), `frontend` (Frontend/UX Specialist), `devops` (DevOps & Packaging Specialist).

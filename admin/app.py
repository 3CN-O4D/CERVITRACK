import os
import secrets
import time
from datetime import datetime, timedelta
from functools import wraps

import requests
from dotenv import load_dotenv
from flask import (Flask, current_app, flash, jsonify, redirect, render_template,
                   request, session, url_for)
from flask_session import Session
from redis import Redis

ADMIN_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(ADMIN_DIR, '.env'))

app = Flask(__name__, instance_path=os.path.join(ADMIN_DIR, 'instance'))
APP_ENV = os.environ.get('APP_ENV', 'development').strip().lower()
IS_PRODUCTION = APP_ENV == 'production'
SECRET_KEY = os.environ.get('SECRET_KEY')
SUPABASE_URL = os.environ.get('SUPABASE_URL', '').rstrip('/')
SUPABASE_ANON_KEY = os.environ.get('SUPABASE_ANON_KEY', '')
API_BASE_URL = os.environ.get(
    'API_BASE_URL', 'http://127.0.0.1:3000/api'
).rstrip('/')
REDIS_URL = os.environ.get('REDIS_URL', '')

if IS_PRODUCTION:
    required = [
        name for name, value in (
            ('SECRET_KEY', SECRET_KEY),
            ('SUPABASE_URL', SUPABASE_URL),
            ('SUPABASE_ANON_KEY', SUPABASE_ANON_KEY),
            ('REDIS_URL', REDIS_URL),
            ('API_BASE_URL', os.environ.get('API_BASE_URL', '')),
        ) if not value
    ]
    if required:
        raise RuntimeError(
            'Missing required production configuration: ' + ', '.join(required)
        )
    invalid = []
    if len(SECRET_KEY) < 32:
        invalid.append('SECRET_KEY must be at least 32 characters')
    if not SUPABASE_URL.startswith('https://'):
        invalid.append('SUPABASE_URL must use HTTPS')
    if not API_BASE_URL.startswith('https://'):
        invalid.append('API_BASE_URL must use HTTPS')
    if SUPABASE_URL.endswith('your-project.supabase.co'):
        invalid.append('SUPABASE_URL must point to the configured project')
    if SUPABASE_ANON_KEY == 'your-supabase-anon-key':
        invalid.append('SUPABASE_ANON_KEY must be configured')
    if invalid:
        raise RuntimeError('Invalid production configuration: ' + '; '.join(invalid))

app.secret_key = SECRET_KEY or secrets.token_urlsafe(32)
app.config['SESSION_COOKIE_HTTPONLY'] = True
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['SESSION_COOKIE_SECURE'] = IS_PRODUCTION
app.config['SESSION_PERMANENT'] = True
app.config['PERMANENT_SESSION_LIFETIME'] = timedelta(hours=8)
app.config['SESSION_USE_SIGNER'] = True

if REDIS_URL:
    app.config['SESSION_TYPE'] = 'redis'
    app.config['SESSION_REDIS'] = Redis.from_url(
        REDIS_URL, socket_connect_timeout=3, socket_timeout=3
    )
else:
    app.config['SESSION_TYPE'] = 'filesystem'
    app.config['SESSION_FILE_DIR'] = os.path.join(app.instance_path, 'sessions')

Session(app)

REQUEST_TIMEOUT = (3, 15)


class ApiError(Exception):
    def __init__(self, message, status_code=502):
        super().__init__(message)
        self.status_code = status_code


def _store_auth_session(auth_data):
    session.clear()
    session['csrf_token'] = secrets.token_urlsafe(32)
    session['access_token'] = auth_data['access_token']
    session['refresh_token'] = auth_data['refresh_token']
    session['token_expires_at'] = time.time() + int(auth_data.get('expires_in', 3600))
    session.permanent = True


def _revoke_auth_session():
    access_token = session.get('access_token')
    if not access_token or not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return
    try:
        response = requests.post(
            f'{SUPABASE_URL}/auth/v1/logout',
            headers={
                'apikey': SUPABASE_ANON_KEY,
                'Authorization': f'Bearer {access_token}',
            },
            timeout=REQUEST_TIMEOUT,
        )
    except requests.RequestException as exc:
        current_app.logger.warning(
            'Supabase sign-out failed: %s', type(exc).__name__
        )
        return
    if not response.ok:
        current_app.logger.warning(
            'Supabase sign-out rejected with status %s', response.status_code
        )


def _refresh_auth_session():
    refresh_token = session.get('refresh_token')
    if not refresh_token:
        return False
    try:
        response = requests.post(
            f'{SUPABASE_URL}/auth/v1/token',
            params={'grant_type': 'refresh_token'},
            headers={'apikey': SUPABASE_ANON_KEY},
            json={'refresh_token': refresh_token},
            timeout=REQUEST_TIMEOUT,
        )
    except requests.RequestException as exc:
        current_app.logger.warning('Supabase token refresh failed: %s', type(exc).__name__)
        return False
    if not response.ok:
        return False
    try:
        auth_data = response.json()
    except ValueError:
        return False
    if not auth_data.get('access_token') or not auth_data.get('refresh_token'):
        return False
    _store_auth_session(auth_data)
    return True


def api_request(method, path, *, params=None, json_body=None, allow_refresh=True):
    token = session.get('access_token')
    if not token:
        raise ApiError('Authentication required', 401)

    if allow_refresh and session.get('token_expires_at', 0) <= time.time() + 60:
        if not _refresh_auth_session():
            session.clear()
            raise ApiError('Your session has expired. Please sign in again.', 401)

    url = f'{API_BASE_URL}/{path.lstrip("/")}'
    headers = {'Authorization': f'Bearer {session["access_token"]}'}
    try:
        response = requests.request(
            method, url, params=params, json=json_body, headers=headers,
            timeout=REQUEST_TIMEOUT,
        )
        if response.status_code == 401 and allow_refresh and _refresh_auth_session():
            headers['Authorization'] = f'Bearer {session["access_token"]}'
            response = requests.request(
                method, url, params=params, json=json_body, headers=headers,
                timeout=REQUEST_TIMEOUT,
            )
    except requests.RequestException as exc:
        current_app.logger.warning(
            'API request failed (%s %s): %s', method, path, type(exc).__name__
        )
        raise ApiError('The data service is unavailable. Please try again.') from exc

    try:
        data = response.json() if response.content else None
    except ValueError as exc:
        current_app.logger.warning(
            'API returned invalid JSON (%s %s, status %s)',
            method, path, response.status_code,
        )
        raise ApiError('The data service returned an invalid response.') from exc

    if not response.ok:
        current_app.logger.warning(
            'API request rejected (%s %s, status %s)',
            method, path, response.status_code,
        )
        message = 'The data service rejected the request.'
        if response.status_code == 401:
            session.clear()
            message = 'Your session has expired. Please sign in again.'
        elif response.status_code == 403:
            message = 'You do not have permission to perform this action.'
        elif response.status_code == 404:
            message = 'The requested record was not found.'
        raise ApiError(message, response.status_code)
    return data


def supabase_login(email, password):
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        raise ApiError('Supabase authentication is not configured.', 503)
    try:
        response = requests.post(
            f'{SUPABASE_URL}/auth/v1/token',
            params={'grant_type': 'password'},
            headers={'apikey': SUPABASE_ANON_KEY},
            json={'email': email, 'password': password},
            timeout=REQUEST_TIMEOUT,
        )
    except requests.RequestException as exc:
        current_app.logger.warning('Supabase sign-in failed: %s', type(exc).__name__)
        raise ApiError('Authentication service is unavailable.', 503) from exc
    if response.status_code in (400, 401):
        raise ApiError('Invalid credentials.', 401)
    if not response.ok:
        current_app.logger.warning(
            'Supabase sign-in rejected with status %s', response.status_code
        )
        raise ApiError('Authentication failed.', 502)
    try:
        auth_data = response.json()
    except ValueError as exc:
        raise ApiError('Authentication service returned an invalid response.', 502) from exc
    if not auth_data.get('access_token') or not auth_data.get('refresh_token'):
        raise ApiError('Authentication service returned an invalid response.', 502)
    return auth_data


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'admin_logged_in' not in session:
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated


def provider_login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'provider_logged_in' not in session and 'admin_logged_in' not in session:
            return redirect(url_for('provider_login'))
        return f(*args, **kwargs)
    return decorated


@app.errorhandler(ApiError)
def handle_api_error(error):
    if request.path.startswith('/api/'):
        return jsonify({'error': str(error)}), error.status_code
    if error.status_code == 401 and request.endpoint not in ('login', 'provider_login'):
        is_provider = 'provider_logged_in' in session
        session.clear()
        flash(str(error), 'warning')
        return redirect(url_for('provider_login' if is_provider else 'login'))
    return render_template(
        'service_error.html', error_message=str(error)
    ), error.status_code


@app.before_request
def enforce_csrf():
    csrf_token = session.setdefault('csrf_token', secrets.token_urlsafe(32))
    if request.method not in ('POST', 'PUT', 'PATCH', 'DELETE'):
        return None
    submitted = request.form.get('csrf_token') or request.headers.get('X-CSRF-Token')
    if not submitted or not secrets.compare_digest(csrf_token, submitted):
        return jsonify({'error': 'Invalid or missing CSRF token'}), 400
    return None


@app.after_request
def set_security_headers(response):
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
    if request.endpoint != 'static':
        response.headers['Cache-Control'] = 'no-store'
    if IS_PRODUCTION:
        response.headers.setdefault(
            'Strict-Transport-Security', 'max-age=31536000; includeSubDomains'
        )
    return response


@app.route('/')
def index():
    if 'admin_logged_in' in session:
        return redirect(url_for('dashboard'))
    if 'provider_logged_in' in session:
        return redirect(url_for('provider_dashboard'))
    return redirect(url_for('login'))


@app.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        email = request.form.get('email', '').strip()
        password = request.form.get('password', '')
        try:
            auth_data = supabase_login(email, password)
            _store_auth_session(auth_data)
            user = auth_data.get('user') or {}
            profile = api_request('GET', 'auth/me')
            if profile.get('role') not in (
                'admin', 'national_admin', 'system_admin', 'super_admin'
            ):
                session.clear()
                session['csrf_token'] = secrets.token_urlsafe(32)
                return render_template(
                    'login.html',
                    error='This account does not have administrator access.',
                )
            try:
                api_request('GET', 'admin/dashboard')
            except ApiError as exc:
                session.clear()
                session['csrf_token'] = secrets.token_urlsafe(32)
                if exc.status_code == 403:
                    return render_template(
                        'login.html',
                        error='This account does not have administrator access.',
                    )
                raise
            session['admin_logged_in'] = True
            session['admin_id'] = user.get('id')
            session['admin_name'] = (
                user.get('user_metadata', {}).get('name')
                or user.get('email', email).split('@')[0]
            )
            return redirect(url_for('dashboard'))
        except ApiError as exc:
            if not session.get('csrf_token'):
                session['csrf_token'] = secrets.token_urlsafe(32)
            return render_template('login.html', error=str(exc))
    return render_template('login.html')


@app.route('/statistics')
@login_required
def statistics():
    import json as _json
    response_data = api_request('GET', 'admin/stats')
    counties = response_data.get('countyStats', [])
    age_groups = response_data.get('ageGroupDistribution', {})
    verdicts = response_data.get('verdictBreakdown', {})
    risks = response_data.get('riskBreakdown', {})
    genders = response_data.get('genderDistribution', {})
    monthly = response_data.get('monthlyTrends', {})
    monthly_positive = response_data.get('monthlyPositive', {})
    age_positive = response_data.get('ageGroupPositive', {})
    totals = response_data.get('overallTotals', {})

    normalized_counties = [{
        'county': county.get('county', 'Unknown'),
        'total_patients': county.get('patients', 0),
        'total_screenings': county.get('screenings', 0),
        'positive_cases': county.get('positive', 0),
        'negative_cases': county.get('negative', 0),
        'high_risk': county.get('high_risk', 0),
        'low_risk': county.get('low_risk', 0),
    } for county in counties]
    normalized_age_groups = [{
        'age_group': group,
        'total': count,
        'positive': age_positive.get(group, 0),
    } for group, count in age_groups.items()]
    normalized_verdicts = [
        {'verdict': verdict, 'count': count} for verdict, count in verdicts.items()
    ]
    normalized_risks = [
        {'risk_tier': tier, 'count': count} for tier, count in risks.items()
    ]
    normalized_genders = [
        {'gender': gender, 'count': count} for gender, count in genders.items()
    ]
    normalized_months = [{
        'month': month,
        'total': count,
        'positive': monthly_positive.get(month, 0),
    } for month, count in monthly.items()]
    normalized_vaccines = [{
        'county': county.get('county', 'Unknown'),
        'total_vaccines': county.get('vaccinated', 0),
    } for county in counties]
    stats_data = {
        'totals': {
            'total_patients': totals.get('totalUsers', 0),
            'total_screenings': totals.get('totalScreenings', 0),
            'total_vaccines': totals.get('totalVaccines', 0),
            'total_positive': sum(
                count for verdict, count in verdicts.items()
                if 'POSITIVE' in verdict.upper()
            ),
        },
        'counties': normalized_counties,
    }

    chart_data = {
        'countyLabels': [c['county'] for c in normalized_counties],
        'countyPositive': [c['positive_cases'] for c in normalized_counties],
        'countyScreenings': [c['total_screenings'] for c in normalized_counties],
        'ageLabels': [item['age_group'] for item in normalized_age_groups],
        'ageTotal': [item['total'] for item in normalized_age_groups],
        'agePositive': [item['positive'] for item in normalized_age_groups],
        'verdictLabels': [item['verdict'] for item in normalized_verdicts],
        'verdictCounts': [item['count'] for item in normalized_verdicts],
        'riskLabels': [item['risk_tier'] for item in normalized_risks],
        'riskCounts': [item['count'] for item in normalized_risks],
        'genderLabels': [item['gender'] for item in normalized_genders],
        'genderCounts': [item['count'] for item in normalized_genders],
        'monthLabels': [item['month'] for item in normalized_months],
        'monthTotal': [item['total'] for item in normalized_months],
        'monthPositive': [item['positive'] for item in normalized_months],
        'vaccineCountyLabels': [
            item['county'] for item in normalized_vaccines[:12]
        ],
        'vaccineCounts': [
            item['total_vaccines'] for item in normalized_vaccines[:12]
        ],
    }

    return render_template('statistics.html', stats=stats_data, chart=_json.dumps(chart_data))


@app.route('/dashboard')
@login_required
def dashboard():
    stats = api_request('GET', 'admin/dashboard')
    distribution = api_request('GET', 'admin/stats').get('riskBreakdown', {})
    risk_distribution = {
        'high': distribution.get('HIGH', distribution.get('high', 0)),
        'moderate': distribution.get('MODERATE', distribution.get('moderate', 0)),
        'low': distribution.get('LOW', distribution.get('low', 0)),
    }

    return render_template('dashboard.html',
                           total_users=stats.get('total_users', 0),
                           screenings_today=stats.get('screenings_today', 0),
                           at_risk_count=stats.get('high_risk_alerts', 0),
                           hpv_positive=stats.get('hpv_positive', 0),
                           followups_completed=stats.get('followups_completed', 0),
                           risk_distribution=risk_distribution,
                           recent_screenings=stats.get('recent_screenings', []))


def _normalize_users(raw_users):
    now = datetime.now()
    out = []
    for u in (raw_users or []):
        if not isinstance(u, dict):
            continue
        risk = (u.get('risk_index') or u.get('risk_tier') or u.get('risk') or 'LOW').upper()
        last_screening = u.get('last_screening_date') or 'Never'
        if u.get('latest_screening') and isinstance(u['latest_screening'], dict):
            last_screening = u['latest_screening'].get('created_at', last_screening)
            if last_screening:
                last_screening = last_screening[:10]
        last_healed = u.get('last_healed_date') or u.get('lastHealedDate')
        hpv_free_days = None
        if last_healed:
            try:
                start = datetime.strptime(last_healed, '%Y-%m-%d')
                hpv_free_days = (now - start).days
            except (ValueError, TypeError):
                pass
        out.append({
            'id': u.get('id'),
            'name': u.get('name', 'Unknown'),
            'email': u.get('email', ''),
            'phone': u.get('phone', ''),
            'role': u.get('role', 'patient'),
            'risk': risk,
            'gender': u.get('gender', ''),
            'county': u.get('county', ''),
            'birth_date': u.get('birth_date', ''),
            'last_screening': last_screening[:10] if last_screening and last_screening != 'Never' else 'Never',
            'lastHealedDate': last_healed,
            'hpv_free_days': hpv_free_days,
            'patient_id': u.get('patient_id', ''),
            'total_screenings': u.get('total_screenings', 0),
            'total_vaccines': u.get('total_vaccines', 0),
        })
    return out


def _normalize_admin_rows(rows):
    normalized = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        item = dict(row)
        related_user = item.get('users') or {}
        if isinstance(related_user, dict):
            item.setdefault('user_name', related_user.get('name', ''))
            item.setdefault('user_email', related_user.get('email', ''))
        normalized.append(item)
    return normalized


def _get_users_list():
    return _fetch_users()


def _fetch_users(endpoint=''):
    path = 'admin/users'
    if endpoint:
        path = f'{path}/{endpoint}'
    raw_users = api_request('GET', path)
    if not isinstance(raw_users, list):
        raise ApiError('The data service returned an invalid user list.')
    return _normalize_users(raw_users)


@app.route('/users')
@login_required
def users():
    search = request.args.get('search', '').lower()
    role_filter = request.args.get('role', '')
    risk_filter = request.args.get('risk', '')
    sort_by = request.args.get('sort', 'name')
    sort_dir = request.args.get('dir', 'asc')

    user_list = _fetch_users()

    if search:
        user_list = [u for u in user_list if search in u['name'].lower() or search in u['email'].lower()]
    if role_filter:
        user_list = [u for u in user_list if u['role'] == role_filter]
    if risk_filter:
        user_list = [u for u in user_list if u['risk'] == risk_filter]

    reverse = sort_dir == 'desc'
    sort_keys = {
        'name': lambda u: u['name'].lower(),
        'email': lambda u: u['email'].lower(),
        'role': lambda u: u['role'],
        'risk': lambda u: u['risk'],
        'last_screening': lambda u: u['last_screening'] if u['last_screening'] != 'Never' else '',
    }
    key = sort_keys.get(sort_by, sort_keys['name'])
    user_list.sort(key=key, reverse=reverse)

    return render_template('users.html', users=user_list, sort_by=sort_by, sort_dir=sort_dir)


@app.route('/users/at-risk')
@login_required
def users_at_risk():
    user_list = _fetch_users('at-risk')
    return render_template('users.html', users=user_list, filter_label='At-Risk')


@app.route('/users/healthy')
@login_required
def users_healthy():
    user_list = _fetch_users('healthy')
    return render_template('users.html', users=user_list, filter_label='Healthy')


def find_user(uid):
    try:
        uid_int = int(uid)
    except (ValueError, TypeError):
        uid_int = None
    users_list = _get_users_list()
    if uid_int:
        match = next((u for u in users_list if u.get('id') == uid_int), None)
        if match:
            return match
    return next((u for u in users_list if str(u.get('id', '')) == str(uid)), None)

@app.route('/user/<user_id>')
@login_required
def user_detail(user_id):
    data = api_request('GET', f'admin/users/{user_id}')
    normalized = _normalize_users([data])
    if not normalized:
        raise ApiError('The data service returned an invalid patient record.')
    user = normalized[0]
    user.update({
        key: data.get(key)
        for key in ('gender', 'county', 'birth_date', 'patient_id', 'total_screenings', 'total_vaccines')
        if key in data
    })
    last_healed = user.get('lastHealedDate')
    if last_healed:
        try:
            user['hpv_free_days'] = (datetime.now() - datetime.strptime(
                last_healed[:10], '%Y-%m-%d'
            )).days
        except (ValueError, TypeError):
            user['hpv_free_days'] = None
    screenings = data.get('screenings', [])
    vaccines = data.get('vaccines', [])
    appointments = data.get('appointments', [])
    lab_results = data.get('lab_results', [])
    followups = data.get('followups', [])

    return render_template('user_detail.html', user=user, screenings=screenings, vaccines=vaccines,
                           appointments=appointments, lab_results=lab_results, followups=followups)


@app.route('/user/<user_id>/notify', methods=['POST'])
@login_required
def user_notify(user_id):
    user = find_user(user_id)
    if not user:
        return redirect(url_for('users'))

    title = request.form.get('title', 'Notification')
    message = request.form.get('message', '')
    api_request('POST', 'admin/notification/send', json_body={
        'user_id': user['id'], 'title': title, 'message': message,
    })

    flash(f'Notification sent to {user["name"]}: "{title}"', 'success')
    return redirect(url_for('user_detail', user_id=user['id']))


@app.route('/user/<user_id>/report')
@login_required
def user_report(user_id):
    user = find_user(user_id)
    if not user:
        return redirect(url_for('users'))
    patient_data = api_request('GET', f'admin/users/{user["id"]}')
    report = api_request('POST', 'admin/report/generate', json_body={
        'user_id': user['id'], 'type': 'screening',
    })
    report['user_name'] = user['name']
    report['date'] = (report.get('created_at') or datetime.now().isoformat())[:10]
    user_screenings = patient_data.get('screenings', [])
    user_vaccines = patient_data.get('vaccines', [])
    hpv_free_days = user.get('hpv_free_days')
    if user.get('lastHealedDate'):
        try:
            hpv_free_days = (datetime.now() - datetime.strptime(
                user['lastHealedDate'][:10], '%Y-%m-%d'
            )).days
        except (ValueError, TypeError):
            hpv_free_days = None

    return render_template('report.html', user=user, report=report,
                           screenings=user_screenings, vaccines=user_vaccines,
                           hpv_free_days=hpv_free_days)


@app.route('/reports')
@login_required
def reports():
    user_id_filter = request.args.get('user_id', '')
    params = {'user_id': user_id_filter} if user_id_filter else None
    reports_list = api_request('GET', 'admin/reports', params=params) or []
    return render_template('reports.html', reports=reports_list, users=_get_users_list())


@app.route('/vaccines')
@login_required
def vaccines():
    vaccine_rows = api_request('GET', 'admin/vaccines')
    return render_template(
        'vaccines.html',
        vaccines=_normalize_admin_rows(vaccine_rows),
        users=_get_users_list(),
    )


@app.route('/vaccines/add', methods=['POST'])
@login_required
def vaccine_add():
    user_id = request.form.get('user_id', '')
    name = request.form.get('name', '')
    hospital = request.form.get('hospital', '')
    date = request.form.get('date', '')

    if user_id and name and date:
        api_request('POST', 'admin/vaccines', json_body={
            'user_id': user_id, 'name': name, 'hospital': hospital, 'date': date,
        })
        flash('Vaccine added successfully', 'success')
    else:
        flash('Please fill in the required fields', 'danger')
    return redirect(url_for('vaccines'))


@app.route('/notifications')
@login_required
def notifications():
    notification_rows = api_request('GET', 'admin/notifications')
    return render_template(
        'notifications.html',
        notifications=_normalize_admin_rows(notification_rows),
        users=_get_users_list(),
    )


@app.route('/appointments')
@login_required
def appointments():
    status_filter = request.args.get('status', '')
    search_query = request.args.get('search', '').lower()
    sort_by = request.args.get('sort', 'date')
    sort_dir = request.args.get('dir', 'desc')

    appt_list = _normalize_admin_rows(api_request('GET', 'admin/appointments'))
    if status_filter:
        appt_list = [a for a in appt_list if a['status'] == status_filter]
    if search_query:
        appt_list = [a for a in appt_list if search_query in a['user_name'].lower() or search_query in a['title'].lower() or search_query in (a.get('notes','') or '').lower()]

    reverse = sort_dir == 'desc'
    sort_keys = {
        'id': lambda a: a['id'],
        'patient': lambda a: a['user_name'].lower(),
        'title': lambda a: a['title'].lower(),
        'facility': lambda a: (a.get('facility') or '').lower(),
        'date': lambda a: a['date'],
        'status': lambda a: a['status'],
    }
    key = sort_keys.get(sort_by, sort_keys['date'])
    appt_list.sort(key=key, reverse=reverse)

    users_list = _get_users_list()
    return render_template('appointments.html', appointments=appt_list, users=users_list, sort_by=sort_by, sort_dir=sort_dir)


@app.route('/appointments/create', methods=['POST'])
@login_required
def appointment_create():
    user_id = request.form.get('user_id', '')
    title = request.form.get('title', '')
    facility = request.form.get('facility', '')
    date = request.form.get('date', '')
    notes = request.form.get('notes', '')

    if user_id and title and date:
        user = find_user(user_id)
        if not user:
            flash('Patient not found', 'danger')
        else:
            api_request('POST', 'admin/appointments', json_body={
                'user_id': user['id'], 'title': title, 'facility': facility,
                'date': date, 'notes': notes,
            })
            flash(f'Appointment created for {user["name"]}: {title}', 'success')
    else:
        flash('Please fill in required fields (Patient, Title, Date)', 'danger')
    return redirect(url_for('appointments'))


@app.route('/appointments/<appointment_id>/status', methods=['POST'])
@login_required
def appointment_update_status(appointment_id):
    new_status = request.form.get('status', '')
    if new_status in ('upcoming', 'completed', 'cancelled'):
        api_request(
            'PUT', f'admin/appointments/{appointment_id}',
            json_body={'status': new_status},
        )
        flash(f'Appointment #{appointment_id} marked as {new_status}', 'success')
    else:
        flash('Invalid appointment status', 'danger')
    return redirect(url_for('appointments'))


@app.route('/lab-results')
@login_required
def lab_results():
    rows = api_request('GET', 'admin/lab-results')
    return render_template(
        'lab_results.html', lab_results=_normalize_admin_rows(rows),
        users=_get_users_list(),
    )


@app.route('/lab-results/add', methods=['POST'])
@login_required
def lab_results_add():
    user_id = request.form.get('user_id', '')
    patient_name = request.form.get('patient_name', '')
    result = request.form.get('result', '')
    notes = request.form.get('notes', '')
    if user_id and patient_name and result:
        api_request('POST', 'admin/lab-results', json_body={
            'user_id': user_id, 'patient_name': patient_name,
            'result': result, 'notes': notes,
        })
        flash('Lab result added successfully', 'success')
    else:
        flash('Please fill in the required fields', 'danger')
    return redirect(url_for('lab_results'))


@app.route('/test-results')
@login_required
def test_results():
    rows = api_request('GET', 'admin/test-results')
    return render_template(
        'test_results.html', test_results=_normalize_admin_rows(rows),
        users=_get_users_list(),
    )


@app.route('/followups')
@login_required
def followups():
    rows = api_request('GET', 'admin/followups')
    return render_template(
        'followups.html', followups=_normalize_admin_rows(rows),
        users=_get_users_list(),
    )


@app.route('/followups/<followup_id>/toggle', methods=['POST'])
@login_required
def followup_toggle(followup_id):
    completed = request.form.get('completed')
    api_request('PATCH', f'admin/followups/{followup_id}', json_body={
        'completed': completed != '0',
    })
    flash(f'Follow-up #{followup_id} updated', 'success')
    return redirect(url_for('followups'))


@app.route('/chats')
@login_required
def chats():
    conv_data = api_request('GET', 'admin/chats/conversations')
    if not isinstance(conv_data, dict) or not isinstance(
        conv_data.get('conversations'), list
    ):
        raise ApiError('The data service returned an invalid conversations response.')
    conversations = []
    for conversation in conv_data.get('conversations', []):
        patient = conversation.get('users') or {}
        conversations.append({
            **conversation,
            'user_name': patient.get('name', 'Patient'),
        })
    conv_data['conversations'] = conversations
    selected_user_id = request.args.get('user_id', '')
    selected_conv_id = request.args.get('conv_id', '')
    selected_user_name = ''
    selected_contact_name = ''
    for conv in (conv_data.get('conversations') or []):
        if str(conv.get('id')) == str(selected_conv_id):
            selected_user_name = conv.get('user_name', '')
            selected_contact_name = conv.get('contact_name', '')
            break
    return render_template('chats.html', **conv_data,
                           users=_get_users_list(),
                           selected_conv_id=selected_conv_id,
                           selected_user_id=selected_user_id,
                           selected_user_name=selected_user_name,
                           selected_contact_id=request.args.get('contact_id', ''),
                           selected_contact_name=selected_contact_name)


@app.route('/chats/start', methods=['POST'])
@login_required
def chat_start():
    user_id = request.form.get('user_id', '')
    contact_id = request.form.get('contact_id', '')
    message = request.form.get('message', '')
    conversation = api_request(
        'POST', 'admin/chats/conversations',
        json_body={'user_id': user_id, 'contact_id': contact_id},
    )
    if message.strip():
        api_request('POST', 'admin/chats/send', json_body={
            'conversation_id': conversation['id'],
            'content': message.strip(),
        })
    return redirect(url_for(
        'chats', conv_id=conversation['id'], user_id=user_id
    ))


@app.route('/api/chats', methods=['GET'])
@login_required
def api_chats_messages():
    conversation_id = request.args.get('conversation_id')
    if not conversation_id:
        return jsonify({'error': 'conversation_id is required'}), 400
    return jsonify(api_request(
        'GET', 'admin/chats/messages',
        params={'conversation_id': conversation_id},
    ))


@app.route('/api/chats/send', methods=['POST'])
@login_required
def api_chats_send():
    data = request.get_json(silent=True) or {}
    return jsonify(api_request(
        'POST', 'admin/chats/send', json_body={
            'conversation_id': data.get('conversation_id'),
            'content': data.get('content', ''),
        },
    ))


@app.route('/api/appointments')
@login_required
def api_appointments():
    appointments = api_request('GET', 'admin/appointments')
    if not isinstance(appointments, list):
        raise ApiError('The data service returned an invalid appointments response.')
    status_filter = request.args.get('status', '').lower()
    if status_filter:
        appointments = [
            item for item in appointments
            if (item.get('status') or '').lower() == status_filter
        ]
    return jsonify(appointments)


@app.route('/api/lab-results')
@login_required
def api_lab_results():
    return jsonify(api_request('GET', 'admin/lab-results'))


@app.route('/api/followups')
@login_required
def api_followups():
    return jsonify(api_request('GET', 'admin/followups'))


@app.route('/settings', methods=['GET', 'POST'])
@login_required
def settings():
    if request.method == 'POST':
        lang = request.form.get('language', 'en')
        theme = request.form.get('theme', 'light')
        session['admin_lang'] = lang
        session['admin_theme'] = theme
        flash(f'Settings saved: Language = {lang.upper()}, Theme = {theme.capitalize()}', 'success')
        return redirect(url_for('settings'))
    return render_template('settings.html', admin_lang=session.get('admin_lang', 'en'), admin_theme=session.get('admin_theme', 'light'))


@app.context_processor
def inject_settings():
    return {
        'admin_lang': session.get('admin_lang', 'en'),
        'admin_theme': session.get('admin_theme', 'light'),
        'csrf_token': session.get('csrf_token', ''),
        'datetime': datetime,
    }


@app.route('/provider/login', methods=['GET', 'POST'])
def provider_login():
    if request.method == 'POST':
        email = request.form.get('email', '')
        password = request.form.get('password', '')
        try:
            auth_data = supabase_login(email, password)
            _store_auth_session(auth_data)
            provider = api_request('POST', 'providers/login', json_body={})
            session['provider_logged_in'] = True
            session['provider_name'] = provider.get('name', 'Provider')
            session['provider_id'] = provider.get('id')
            return redirect(url_for('provider_dashboard'))
        except ApiError as exc:
            session.clear()
            session['csrf_token'] = secrets.token_urlsafe(32)
            return render_template('provider_login.html', error=str(exc))
    return render_template('provider_login.html')


@app.route('/provider/logout', methods=['POST'])
def provider_logout():
    _revoke_auth_session()
    session.clear()
    return redirect(url_for('provider_login'))


@app.route('/provider/dashboard')
@provider_login_required
def provider_dashboard():
    search = request.args.get('search', '')
    location = request.args.get('location', '')
    risk = request.args.get('risk', '')
    params = {'search': search} if search else None
    patients = api_request('GET', 'providers/patients', params=params)

    if not isinstance(patients, list):
        raise ApiError('The provider patient list returned an invalid response.')
    if location and patients:
        patients = [p for p in patients if location.lower() in (p.get('county') or p.get('location') or '').lower()]
    if risk and patients:
        patients = [p for p in patients if risk.upper() in (p.get('risk') or p.get('risk_tier') or p.get('risk_index') or '').upper()]

    return render_template('provider_dashboard.html', patients=patients,
                           provider_name=session.get('provider_name', 'Provider'))


@app.route('/provider/patient/<patient_id>')
@provider_login_required
def provider_patient(patient_id):
    patient_data = api_request('GET', f'providers/patient/{patient_id}')
    return render_template('provider_patient.html', patient=patient_data)


@app.route('/provider/patient/<patient_id>/messages')
@provider_login_required
def provider_messages(patient_id):
    patient_data = api_request('GET', f'providers/patient/{patient_id}')
    return render_template('provider_messages.html', patient=patient_data)


@app.route('/api/provider/send-message', methods=['POST'])
@provider_login_required
def provider_send_message():
    data = request.get_json(silent=True) or {}
    patient_id = data.get('patient_id')
    content = (data.get('content') or '').strip()
    if not patient_id or not content:
        return jsonify({'error': 'patient_id and content are required'}), 400
    result = api_request('POST', 'providers/messages/send', json_body={
        'user_id': patient_id,
        'sender': 'staff',
        'message': content,
    })
    return jsonify(result)


@app.route('/api/provider/messages')
@provider_login_required
def provider_messages_api():
    patient_id = request.args.get('user_id')
    if not patient_id:
        return jsonify({'error': 'user_id is required'}), 400
    messages = api_request(
        'GET', 'telehealth/messages', params={'user_id': patient_id}
    )
    if not isinstance(messages, list):
        raise ApiError('The data service returned an invalid messages response.')
    return jsonify([{
        **message,
        'content': message.get('message', ''),
        'sender_type': 'patient' if message.get('sender') == 'patient' else 'staff',
    } for message in messages])


@app.route('/provider/patient/<patient_id>/notify', methods=['POST'])
@provider_login_required
def provider_notify(patient_id):
    title = request.form.get('title', 'Notification')
    message = request.form.get('message', '')
    api_request('POST', 'providers/notification/send', json_body={
        'user_id': patient_id, 'title': title, 'message': message,
    })
    flash('Notification sent successfully', 'success')
    return redirect(url_for('provider_patient', patient_id=patient_id))


@app.route('/provider/patient/<patient_id>/schedule')
@provider_login_required
def provider_schedule_form(patient_id):
    patient_data = api_request('GET', f'providers/patient/{patient_id}')
    return render_template('provider_schedule.html', patient=patient_data)


@app.route('/provider/patient/<patient_id>/schedule', methods=['POST'])
@provider_login_required
def provider_schedule(patient_id):
    action_type = request.form.get('action_type', 'screening')
    date = request.form.get('date', '')
    notes = request.form.get('notes', '')
    api_request('POST', f'providers/patient/{patient_id}/schedule', json_body={
        'action_type': action_type, 'date': date, 'notes': notes,
    })
    flash(f'{action_type.capitalize()} scheduled successfully', 'success')
    return redirect(url_for('provider_patient', patient_id=patient_id))


@app.route('/logout', methods=['POST'])
def logout():
    _revoke_auth_session()
    session.clear()
    return redirect(url_for('login'))


if __name__ == '__main__':
    app.run(
        host=os.environ.get('HOST', '127.0.0.1'),
        port=int(os.environ.get('PORT', '5001')),
        debug=not IS_PRODUCTION,
    )

# ZAP by Checkmarx Scanning Report

ZAP by [Checkmarx](https://checkmarx.com/).


## Summary of Alerts

| Risk Level | Number of Alerts |
| --- | --- |
| High | 0 |
| Medium | 0 |
| Low | 2 |
| Informational | 2 |




## Insights

| Level | Reason | Site | Description | Statistic |
| --- | --- | --- | --- | --- |
| Low | Warning |  | ZAP warnings logged - see the zap.log file for details | 12    |
| Info | Informational | http://localhost:8160 | Percentage of responses with status code 2xx | 84 % |
| Info | Informational | http://localhost:8160 | Percentage of responses with status code 4xx | 15 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with content type application/json | 95 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with content type application/pdf | 2 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with content type text/csv | 2 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with method GET | 78 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with method PATCH | 2 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with method POST | 16 % |
| Info | Informational | http://localhost:8160 | Percentage of endpoints with method PUT | 2 % |
| Info | Informational | http://localhost:8160 | Count of total endpoints | 42    |
| Info | Informational | http://localhost:8160 | Percentage of slow responses | 45 % |







## Alerts

| Name | Risk Level | Number of Instances |
| --- | --- | --- |
| Cookie No HttpOnly Flag | Low | Systemic |
| Private IP Disclosure | Low | 2 |
| Session Management Response Identified | Informational | 41 |
| User Agent Fuzzer | Informational | Systemic |




## Alert Detail



### [ Cookie No HttpOnly Flag ](https://www.zaproxy.org/docs/alerts/10010/)



##### Low (Medium)

### Description

A cookie has been set without the HttpOnly flag, which means that the cookie can be accessed by JavaScript. If a malicious script can be run on this page then the cookie will be accessible and can be transmitted to another site. If this is a session cookie then session hijacking may be possible.

* URL: http://localhost:8160/api/health
  * Node Name: `http://localhost:8160/api/health`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8160/api/privacy
  * Node Name: `http://localhost:8160/api/privacy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8160/api/staff/accounts
  * Node Name: `http://localhost:8160/api/staff/accounts`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8160/api/staff/audit-log/export%3Ffrom=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1
  * Node Name: `http://localhost:8160/api/staff/audit-log/export (account,action,from,to)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8160/api/staff/backups
  * Node Name: `http://localhost:8160/api/staff/backups`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``

Instances: Systemic


### Solution

Ensure that the HttpOnly flag is set for all cookies.

### Reference


* [ https://owasp.org/www-community/HttpOnly ](https://owasp.org/www-community/HttpOnly)


#### CWE Id: [ 1004 ](https://cwe.mitre.org/data/definitions/1004.html)


#### WASC Id: 13

#### Source ID: 3

### [ Private IP Disclosure ](https://www.zaproxy.org/docs/alerts/2/)



##### Low (Medium)

### Description

A private IP (such as 10.x.x.x, 172.x.x.x, 192.168.x.x) or an Amazon EC2 private hostname (for example, ip-10-0-56-78) has been found in the HTTP response body. This information might be helpful for further attacks targeting internal systems.

* URL: http://localhost:8160/api/staff/audit-log%3Ffrom=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1
  * Node Name: `http://localhost:8160/api/staff/audit-log (account,action,from,to)`
  * Method: `GET`
  * Parameter: ``
  * Attack: ``
  * Evidence: `10.77.160.1`
  * Other Info: `10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
`
* URL: http://localhost:8160/api/staff/audit-log/export%3Ffrom=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1
  * Node Name: `http://localhost:8160/api/staff/audit-log/export (account,action,from,to)`
  * Method: `GET`
  * Parameter: ``
  * Attack: ``
  * Evidence: `10.77.160.1`
  * Other Info: `10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
10.77.160.1
`


Instances: 2

### Solution

Remove the private IP address from the HTTP response body. For comments, use JSP/ASP/PHP comment instead of HTML/JavaScript comment which can be seen by client browsers.

### Reference


* [ https://datatracker.ietf.org/doc/html/rfc1918 ](https://datatracker.ietf.org/doc/html/rfc1918)


#### CWE Id: [ 497 ](https://cwe.mitre.org/data/definitions/497.html)


#### WASC Id: 13

#### Source ID: 3

### [ Session Management Response Identified ](https://www.zaproxy.org/docs/alerts/10112/)



##### Informational (Medium)

### Description

The given response has been identified as containing a session management token. The 'Other Info' field contains a set of header tokens that can be used in the Header Based Session Management Method. If the request is in a context which has a Session Management Method set to "Auto-Detect" then this rule will change the session management to use the tokens identified.

* URL: http://localhost:8160/api/privacy
  * Node Name: `http://localhost:8160/api/privacy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/accounts
  * Node Name: `http://localhost:8160/api/staff/accounts`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/audit-log%3Ffrom=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1
  * Node Name: `http://localhost:8160/api/staff/audit-log (account,action,from,to)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/audit-log/export%3Ffrom=2026-01-01&to=2026-12-31&action=staff.sign_in&account=1
  * Node Name: `http://localhost:8160/api/staff/audit-log/export (account,action,from,to)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/backups
  * Node Name: `http://localhost:8160/api/staff/backups`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/facility-information
  * Node Name: `http://localhost:8160/api/staff/facility-information`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/gym-settings
  * Node Name: `http://localhost:8160/api/staff/gym-settings`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/me
  * Node Name: `http://localhost:8160/api/staff/me`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/notices
  * Node Name: `http://localhost:8160/api/staff/notices`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/notices/manage
  * Node Name: `http://localhost:8160/api/staff/notices/manage`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/occupancy
  * Node Name: `http://localhost:8160/api/staff/occupancy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/people/1/new-photo
  * Node Name: `http://localhost:8160/api/staff/people/1/new-photo`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/people/1/photo
  * Node Name: `http://localhost:8160/api/staff/people/1/photo`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/roster/download%3Fformat=pdf
  * Node Name: `http://localhost:8160/api/staff/roster/download (format)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/schedule
  * Node Name: `http://localhost:8160/api/staff/schedule`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/sessions%3Fsearch=ana
  * Node Name: `http://localhost:8160/api/staff/sessions (search)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/sessions/1
  * Node Name: `http://localhost:8160/api/staff/sessions/1`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/sessions/1/photo
  * Node Name: `http://localhost:8160/api/staff/sessions/1/photo`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/terms
  * Node Name: `http://localhost:8160/api/staff/terms`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/users%3Fsearch=ana
  * Node Name: `http://localhost:8160/api/staff/users (search)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/access
  * Node Name: `http://localhost:8160/api/user/access`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/check-in
  * Node Name: `http://localhost:8160/api/user/check-in`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/emergency-contact
  * Node Name: `http://localhost:8160/api/user/emergency-contact`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/facility-information
  * Node Name: `http://localhost:8160/api/user/facility-information`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/me
  * Node Name: `http://localhost:8160/api/user/me`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/notices
  * Node Name: `http://localhost:8160/api/user/notices`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/occupancy
  * Node Name: `http://localhost:8160/api/user/occupancy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/photo
  * Node Name: `http://localhost:8160/api/user/photo`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/registration/privacy
  * Node Name: `http://localhost:8160/api/user/registration/privacy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/registration/waiver
  * Node Name: `http://localhost:8160/api/user/registration/waiver`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/schedule
  * Node Name: `http://localhost:8160/api/user/schedule`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/visits
  * Node Name: `http://localhost:8160/api/user/visits`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/locale
  * Node Name: `http://localhost:8160/api/user/locale ()({locale})`
  * Method: `PATCH`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/check-in
  * Node Name: `http://localhost:8160/api/staff/check-in ()({user_id})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/claims/lookup
  * Node Name: `http://localhost:8160/api/staff/claims/lookup ()({number})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/notices
  * Node Name: `http://localhost:8160/api/staff/notices ()({text_es,text_en,shown_from})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/people/search
  * Node Name: `http://localhost:8160/api/staff/people/search ()({search})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/roster/search
  * Node Name: `http://localhost:8160/api/staff/roster/search ()({search,status})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/staff/schedule
  * Node Name: `http://localhost:8160/api/staff/schedule ()({type,starts_at,ends_at,text_es,text_en})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/renewal/lookup
  * Node Name: `http://localhost:8160/api/user/renewal/lookup ()({authorization_number})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8160/api/user/emergency-contact
  * Node Name: `http://localhost:8160/api/user/emergency-contact ()({emergency_contact_name,emergency_contact_phone})`
  * Method: `PUT`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`


Instances: 41

### Solution

This is an informational alert rather than a vulnerability and so there is nothing to fix.

### Reference


* [ https://www.zaproxy.org/docs/desktop/addons/authentication-helper/session-mgmt-id/ ](https://www.zaproxy.org/docs/desktop/addons/authentication-helper/session-mgmt-id/)



#### Source ID: 3

### [ User Agent Fuzzer ](https://www.zaproxy.org/docs/alerts/10104/)



##### Informational (Medium)

### Description

Check for differences in response based on fuzzed User Agent (eg. mobile sites, access as a Search Engine Crawler). Compares the response statuscode and the hashcode of the response body with the original response.

* URL: http://localhost:8160/api/user/locale
  * Node Name: `http://localhost:8160/api/user/locale ()({locale})`
  * Method: `PATCH`
  * Parameter: `Header User-Agent`
  * Attack: `Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)`
  * Evidence: ``
  * Other Info: ``
* URL: http://localhost:8160/api/staff/notices
  * Node Name: `http://localhost:8160/api/staff/notices ()({text_es,text_en,shown_from})`
  * Method: `POST`
  * Parameter: `Header User-Agent`
  * Attack: `Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)`
  * Evidence: ``
  * Other Info: ``
* URL: http://localhost:8160/api/staff/schedule
  * Node Name: `http://localhost:8160/api/staff/schedule ()({type,starts_at,ends_at,text_es,text_en})`
  * Method: `POST`
  * Parameter: `Header User-Agent`
  * Attack: `Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)`
  * Evidence: ``
  * Other Info: ``

Instances: Systemic


### Solution



### Reference


* [ https://owasp.org/www-project-web-security-testing-guide/ ](https://owasp.org/www-project-web-security-testing-guide/)



#### Source ID: 1



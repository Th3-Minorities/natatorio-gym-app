# ZAP by Checkmarx Scanning Report

ZAP by [Checkmarx](https://checkmarx.com/).


## Summary of Alerts

| Risk Level | Number of Alerts |
| --- | --- |
| High | 0 |
| Medium | 0 |
| Low | 1 |
| Informational | 3 |




## Insights

| Level | Reason | Site | Description | Statistic |
| --- | --- | --- | --- | --- |
| Low | Warning |  | ZAP warnings logged - see the zap.log file for details | 12    |
| Info | Informational | http://localhost:8104 | Percentage of responses with status code 2xx | 63 % |
| Info | Informational | http://localhost:8104 | Percentage of responses with status code 4xx | 36 % |
| Info | Informational | http://localhost:8104 | Percentage of endpoints with content type application/json | 100 % |
| Info | Informational | http://localhost:8104 | Percentage of endpoints with method GET | 56 % |
| Info | Informational | http://localhost:8104 | Percentage of endpoints with method PATCH | 4 % |
| Info | Informational | http://localhost:8104 | Percentage of endpoints with method POST | 40 % |
| Info | Informational | http://localhost:8104 | Count of total endpoints | 25    |
| Info | Informational | http://localhost:8104 | Percentage of slow responses | 34 % |







## Alerts

| Name | Risk Level | Number of Instances |
| --- | --- | --- |
| Cookie No HttpOnly Flag | Low | Systemic |
| Authentication Request Identified | Informational | 2 |
| Session Management Response Identified | Informational | 23 |
| User Agent Fuzzer | Informational | Systemic |




## Alert Detail



### [ Cookie No HttpOnly Flag ](https://www.zaproxy.org/docs/alerts/10010/)



##### Low (Medium)

### Description

A cookie has been set without the HttpOnly flag, which means that the cookie can be accessed by JavaScript. If a malicious script can be run on this page then the cookie will be accessible and can be transmitted to another site. If this is a session cookie then session hijacking may be possible.

* URL: http://localhost:8104/api/privacy
  * Node Name: `http://localhost:8104/api/privacy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8104/api/staff/me
  * Node Name: `http://localhost:8104/api/staff/me`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8104/api/staff/occupancy
  * Node Name: `http://localhost:8104/api/staff/occupancy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8104/api/staff/people%3Fsearch=ana
  * Node Name: `http://localhost:8104/api/staff/people (search)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `Set-Cookie: XSRF-TOKEN`
  * Other Info: ``
* URL: http://localhost:8104/api/staff/people/1/photo
  * Node Name: `http://localhost:8104/api/staff/people/1/photo`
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

### [ Authentication Request Identified ](https://www.zaproxy.org/docs/alerts/10111/)



##### Informational (High)

### Description

The given request has been identified as an authentication request. The 'Other Info' field contains a set of key=value lines which identify any relevant fields. If the request is in a context which has an Authentication Method set to "Auto-Detect" then this rule will change the authentication to match the request identified.

* URL: http://localhost:8104/api/staff/sign-in
  * Node Name: `http://localhost:8104/api/staff/sign-in ()({email,password})`
  * Method: `POST`
  * Parameter: `email`
  * Attack: ``
  * Evidence: `password`
  * Other Info: `userParam=email
userValue=nobody@example.com
passwordParam=password
referer=http://localhost:8104/`
* URL: http://localhost:8104/api/user/sign-in
  * Node Name: `http://localhost:8104/api/user/sign-in ()({email,password})`
  * Method: `POST`
  * Parameter: `email`
  * Attack: ``
  * Evidence: `password`
  * Other Info: `userParam=email
userValue=nobody@example.com
passwordParam=password
referer=http://localhost:8104/`


Instances: 2

### Solution

This is an informational alert rather than a vulnerability and so there is nothing to fix.

### Reference


* [ https://www.zaproxy.org/docs/desktop/addons/authentication-helper/auth-req-id/ ](https://www.zaproxy.org/docs/desktop/addons/authentication-helper/auth-req-id/)



#### Source ID: 3

### [ Session Management Response Identified ](https://www.zaproxy.org/docs/alerts/10112/)



##### Informational (Medium)

### Description

The given response has been identified as containing a session management token. The 'Other Info' field contains a set of header tokens that can be used in the Header Based Session Management Method. If the request is in a context which has a Session Management Method set to "Auto-Detect" then this rule will change the session management to use the tokens identified.

* URL: http://localhost:8104/api/health
  * Node Name: `http://localhost:8104/api/health`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/privacy
  * Node Name: `http://localhost:8104/api/privacy`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/accounts
  * Node Name: `http://localhost:8104/api/staff/accounts`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/me
  * Node Name: `http://localhost:8104/api/staff/me`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/people%3Fsearch=ana
  * Node Name: `http://localhost:8104/api/staff/people (search)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/roster%3Fstatus=all&search=ana
  * Node Name: `http://localhost:8104/api/staff/roster (search,status)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/roster/download%3Fformat=csv
  * Node Name: `http://localhost:8104/api/staff/roster/download (format)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/sessions%3Fsearch=ana
  * Node Name: `http://localhost:8104/api/staff/sessions (search)`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/sessions/1
  * Node Name: `http://localhost:8104/api/staff/sessions/1`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/terms
  * Node Name: `http://localhost:8104/api/staff/terms`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/check-in
  * Node Name: `http://localhost:8104/api/user/check-in`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/me
  * Node Name: `http://localhost:8104/api/user/me`
  * Method: `GET`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/locale
  * Node Name: `http://localhost:8104/api/user/locale ()({locale})`
  * Method: `PATCH`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/accounts
  * Node Name: `http://localhost:8104/api/staff/accounts ()({name,email,role})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/check-in
  * Node Name: `http://localhost:8104/api/staff/check-in ()({user_id})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/invitation/validate
  * Node Name: `http://localhost:8104/api/staff/invitation/validate ()({token})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/password/validate
  * Node Name: `http://localhost:8104/api/staff/password/validate ()({email,token})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/roster
  * Node Name: `http://localhost:8104/api/staff/roster ()({name,sport,student_number,institutional_email})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/sign-in
  * Node Name: `http://localhost:8104/api/staff/sign-in ()({email,password})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/staff/terms
  * Node Name: `http://localhost:8104/api/staff/terms ()({name,starts_on,ends_on})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/check-in
  * Node Name: `http://localhost:8104/api/user/check-in ()({latitude,longitude,accuracy})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/password/validate
  * Node Name: `http://localhost:8104/api/user/password/validate ()({email,token})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`
* URL: http://localhost:8104/api/user/sign-in
  * Node Name: `http://localhost:8104/api/user/sign-in ()({email,password})`
  * Method: `POST`
  * Parameter: `XSRF-TOKEN`
  * Attack: ``
  * Evidence: `XSRF-TOKEN`
  * Other Info: `cookie:XSRF-TOKEN
cookie:natatorio-gym-session`


Instances: 23

### Solution

This is an informational alert rather than a vulnerability and so there is nothing to fix.

### Reference


* [ https://www.zaproxy.org/docs/desktop/addons/authentication-helper/session-mgmt-id/ ](https://www.zaproxy.org/docs/desktop/addons/authentication-helper/session-mgmt-id/)



#### Source ID: 3

### [ User Agent Fuzzer ](https://www.zaproxy.org/docs/alerts/10104/)



##### Informational (Medium)

### Description

Check for differences in response based on fuzzed User Agent (eg. mobile sites, access as a Search Engine Crawler). Compares the response statuscode and the hashcode of the response body with the original response.

* URL: http://localhost:8104/api/user/locale
  * Node Name: `http://localhost:8104/api/user/locale ()({locale})`
  * Method: `PATCH`
  * Parameter: `Header User-Agent`
  * Attack: `Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)`
  * Evidence: ``
  * Other Info: ``
* URL: http://localhost:8104/api/staff/accounts
  * Node Name: `http://localhost:8104/api/staff/accounts ()({name,email,role})`
  * Method: `POST`
  * Parameter: `Header User-Agent`
  * Attack: `Mozilla/4.0 (compatible; MSIE 8.0; Windows NT 6.1)`
  * Evidence: ``
  * Other Info: ``
* URL: http://localhost:8104/api/staff/terms
  * Node Name: `http://localhost:8104/api/staff/terms ()({name,starts_on,ends_on})`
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



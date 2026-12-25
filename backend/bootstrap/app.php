<?php

use App\Exceptions\ApiErrorRenderer;
use App\Exceptions\ApiException;
use App\Http\Middleware\EnsureStaffRole;
use App\Http\Middleware\EnsureStaffSessionIsActive;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // The API has no login page, so guests get a 401 instead of a redirect to route('login').
        $middleware->redirectGuestsTo(fn () => null);

        // The PWA signs in with Sanctum cookies on the same origin, not tokens (context.md).
        $middleware->statefulApi();

        // One limit for every /api route; AppServiceProvider defines it (API4).
        $middleware->throttleApi();

        // The audit log needs the real client IP, so only listed proxies may set it (REQ-NF-39).
        $middleware->replace(TrustProxies::class, App\Http\Middleware\TrustProxies::class);

        // A-16's screen keeps asking whether a restore is still running while the app is in maintenance (#86).
        $middleware->preventRequestsDuringMaintenance(except: ['api/staff/backups']);

        // The pasted roster keeps its blank first lines, so each row number matches the line in the box (#207).
        $middleware->trimStrings(except: [fn (Request $request) => $request->is('api/staff/roster/paste', 'api/staff/roster/paste/review')]);

        // Every staff route: auth:staff, then staff.active (E-130), then role:... (REQ-F-52).
        $middleware->alias([
            'staff.active' => EnsureStaffSessionIsActive::class,
            'role' => EnsureStaffRole::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Expected errors with a stable code are part of the API, not bugs.
        $exceptions->dontReport(ApiException::class);

        // A query error's message carries PostgreSQL's DETAIL line (Key (email)=(...), Failing row contains (...)), and the
        // previous exception repeats it, so the log gets the SQLSTATE, the SQL with its placeholders, the call sites and
        // the driver's first line only when it cannot hold a value. It also covers a QueryException
        // inside another exception and a bare PDOException; anything else is reported as usual.
        $exceptions->reportable(function (Throwable $e) {
            // The first line of the driver's message (the constraint, the refused connection), or null when it could hold
            // a value. Only the classes whose first line names an object or a server are listed: 08 connection, 23
            // integrity (the value is in the DETAIL line, never kept), 40 rolled back, 53 resources, 55 lock, 57 stopped.
            // Class 22 (data exception) quotes the value in its first line ("invalid input syntax for type integer: ..."),
            // so it and every class not listed give nothing.
            $cause = function (PDOException $error): ?string {
                $driver = $error instanceof QueryException && $error->getPrevious() instanceof PDOException ? $error->getPrevious() : $error;
                $message = $driver->getMessage();
                // A QueryException with no driver exception inside it has the SQL in its message.
                if ($driver instanceof QueryException || preg_match('/^SQLSTATE\[(\w{2})\w{3}\]/', $message, $state) !== 1) {
                    return null;
                }

                return in_array($state[1], ['08', '23', '40', '53', '55', '57'], true) ? strtok($message, "\n") : null;
            };
            $database = $e;
            while ($database !== null && ! $database instanceof PDOException) {
                $database = $database->getPrevious();
            }
            if ($database === null) {
                return;
            }
            $context = [];
            foreach (['userId' => 'web', 'staffId' => 'staff'] as $key => $guard) {
                try {
                    $context[$key] = Auth::guard($guard)->id();
                } catch (Throwable) {
                    // The guard may need the database, which is what failed.
                }
            }
            Log::error('Database error', array_filter([
                'sqlstate' => $database->getCode(),
                'cause' => $cause($database),
                'sql' => $database instanceof QueryException ? $database->getSql() : null,
                'exception' => $e::class,
                'database_exception' => $database === $e ? null : $database::class,
                'at' => collect($database->getTrace())->take(15)->map(fn (array $frame) => ($frame['file'] ?? '[internal]').':'.($frame['line'] ?? 0))->all(),
            ] + $context, fn ($value) => $value !== null && $value !== []));

            return false;
        });

        // The store key and secret never go into the session after a validation error (#25).
        $exceptions->dontFlash(['consumer_key', 'consumer_secret']);

        // Every /api response uses one error format (docs/design/api-conventions.md).
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api', 'api/*')) {
                return null;
            }

            return ApiErrorRenderer::render($e);
        });
    })->create();

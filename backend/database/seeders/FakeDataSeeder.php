<?php

namespace Database\Seeders;

use App\Console\Commands\LoadBaseSchedule;
use App\Models\AcademicTerm;
use App\Models\AuditLogEntry;
use App\Models\Authorization;
use App\Models\DailyVisitTotal;
use App\Models\EmailLink;
use App\Models\FacilityInformation;
use App\Models\FacilitySession;
use App\Models\Import;
use App\Models\ImportedMembership;
use App\Models\ManualVisitCount;
use App\Models\Notice;
use App\Models\RosterRecord;
use App\Models\ScheduleSlot;
use App\Models\Setting;
use App\Models\StaffAccount;
use App\Models\User;
use App\Models\WaiverAcceptance;
use App\Services\CheckIns;
use App\Support\RosterFields;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Database\Factories\FakePerson;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Random\Engine\Mt19937;
use Random\Randomizer;

/**
 * Fake data for every data model table, for development, demos and test evidence (issue #81).
 * Never real student, employee or payment data. Every staff account's password is "password".
 */
class FakeDataSeeder extends Seeder
{
    /** Fixed Authorization Numbers for the browser flow tests (#152): one unclaimed order per browser, one claimed, one expired. */
    public const FREE_AUTHORIZATION_NUMBERS = ['PRUEBA1', 'PRUEBA2'];

    public const CLAIMED_AUTHORIZATION_NUMBER = 'USADO01';

    public const EXPIRED_AUTHORIZATION_NUMBER = 'VENCIDO';

    /** The claimed order's account, with a current authorization and a photo, for the Check In flow tests. */
    public const CHECK_IN_EMAIL = 'pago-activo@example.com';

    /** The one active roster record nobody has claimed yet; registration finds this athlete. */
    public const FREE_STUDENT_NUMBER = '802000001';

    /** The student number of a claimed roster record, for the athlete registration flow test (#152). */
    public const CLAIMED_STUDENT_NUMBER = '802000002';

    /** Claimed under another account, with no account for the roster email: lookup refuses 802000003 (#152). */
    public const CLAIMED_WITHOUT_ACCOUNT_STUDENT_NUMBER = '802000003';

    /** Extra demo members and athletes, so the busy hours of the User statistics reach Moderada and Alta (E-208). */
    public const CROWD_MEMBERS = 150;

    public const CROWD_ATHLETES = 80;

    /** Paid orders nobody has registered with, and roster athletes with no account, left so a new member and a new athlete can register on camera and again on a retake. */
    public const FREE_ORDERS = 12;

    public const FREE_ATHLETES = 12;

    /** The presets of the sports table with how often each one is on the roster. */
    private const SPORT_WEIGHTS = [
        'Atletismo (pista y campo)' => 6, 'Natación' => 5, 'Voleibol de cancha' => 5, 'Baloncesto 5×5' => 5, 'Fútbol (balompié)' => 5,
        'Béisbol' => 4, 'Sóftbol' => 4, 'Campo traviesa' => 3, 'Tenis de campo' => 3, 'Judo' => 2, 'Taekwondo' => 2,
        'Halterofilia (levantamiento de pesas)' => 2, 'Lucha olímpica' => 2, 'Baile (Dance Team)' => 2, 'Porrismo (Cheerleading)' => 2,
        'Voleibol de playa' => 2, 'Tenis de mesa' => 1, 'Baloncesto 3×3' => 1,
    ];

    private Randomizer $random;

    /** @var array<string, true> */
    private array $studentNumbers = [];

    /** @var array<string, true> */
    private array $authorizationNumbers = [];

    /** The store order reference of the next order, in order, like the store's own count. */
    private int $order = 1048;

    /** Where the next person's name comes from: members, athletes, staff and emergency contacts each have their own run of the list. */
    private int $members = 0;

    private int $athleteNames = 400;

    private int $staffNames = 700;

    private int $contacts = 900;

    /** @var array<int, CarbonInterface> the moment of the last order of each term, so a later order is never paid before an earlier one */
    private array $paidCursors = [];

    private Import $bulkImport;

    private Import $pastImport;

    private StaffAccount $invited;

    public function run(): void
    {
        if (app()->environment('production')) {
            $this->command?->warn('Fake data is never seeded in production.');

            return;
        }

        FakePerson::reset();
        $this->random = new Randomizer(new Mt19937(2027));
        // The three fixed numbers are never given to anyone else.
        $this->studentNumbers = array_fill_keys([self::FREE_STUDENT_NUMBER, self::CLAIMED_STUDENT_NUMBER, self::CLAIMED_WITHOUT_ACCOUNT_STUDENT_NUMBER], true);

        $this->content();
        [$current, , $past] = $this->terms();
        [$admin, $staff] = $this->staff();
        $this->imports($current, $past);
        $paid = $this->paidMembers($current);
        $athletes = $this->athletes($current);
        $manual = $this->manualGrant($current);
        $this->accessCases($current, $past);
        $this->storeOrderCases();
        $this->links();
        $this->browserTestUser();
        $this->signInData();
        $this->visits($paid, $athletes, $manual, $admin, $staff);
        [$crowdMembers, $crowdAthletes] = $this->crowd($current);
        $this->freeRegistrations($current, $past);
        $this->demoCases($crowdMembers);
        $this->pastWeeks([...$paid, $manual, ...$crowdMembers], [...$athletes, ...$crowdAthletes], [...$crowdMembers, ...$crowdAthletes]);
        $this->auditLog($admin, $staff, $manual, $crowdMembers);
        $this->photos();
        $this->bulkImport->update(['created_count' => ImportedMembership::query()->where('import_id', $this->bulkImport->id)->count()]);
    }

    /**
     * A drawn figure, not a real face, at every seeded photo path, so Staff can compare the photo right after a seed (#193).
     * Eight looks (background, figure, head, shoulders, hair) by authorization id, so a list of people shows different photos.
     */
    private function photos(): void
    {
        $backgrounds = ['#dfe7ef', '#e8e0d4', '#dcebe2', '#efdfe3', '#e3e0ef', '#f1ead2', '#d9e6ea', '#ebe1da'];
        $figures = ['#5b6b7c', '#7a6652', '#4f7160', '#8a5c68', '#625a85', '#85763a', '#4d7380', '#80604c'];
        $hair = ['#2b2b2b', null, '#4a3426', null, '#1c1c1c', '#6b4a2f', null, '#3a2a22'];
        $jpegs = [];
        $jpeg = function (int $variant) use (&$jpegs, $backgrounds, $figures, $hair): string {
            return $jpegs[$variant] ??= (function () use ($variant, $backgrounds, $figures, $hair) {
                $head = 54 + ($variant % 4) * 6;
                $shoulders = 105 + ($variant % 3) * 15;
                $draw = new \ImagickDraw;
                $draw->setFillColor($figures[$variant]);
                $draw->circle(150, 150, 150 + $head, 150);
                $draw->ellipse(150, 410, $shoulders, 135, 180, 360);
                if ($hair[$variant] !== null) {
                    $draw->setFillColor($hair[$variant]);
                    $draw->ellipse(150, 140, $head + 3, $head + 6, 180, 360);
                }
                $image = new \Imagick;
                $image->newImage(300, 400, $backgrounds[$variant]);
                $image->drawImage($draw);
                $image->setImageFormat('jpeg');

                return $image->getImageBlob();
            })();
        };

        foreach (Authorization::query()->where(fn ($query) => $query->whereNotNull('photo_path')->orWhereNotNull('new_photo_path'))->get(['id', 'photo_path', 'new_photo_path']) as $authorization) {
            foreach ([$authorization->photo_path, $authorization->new_photo_path] as $path) {
                if ($path !== null && ! Storage::disk('local')->exists($path)) {
                    Storage::disk('local')->put($path, $jpeg($authorization->id % 8));
                }
            }
        }
    }

    private function content(): void
    {
        // The office's direct line, its email and the store page of the membership, as the Comprar membresía button and the help line use them.
        Setting::create(['name' => 'contact_phone', 'value' => '787-265-3866']);
        Setting::create(['name' => 'contact_email', 'value' => 'actividadesatleticas@uprm.edu']);
        Setting::create(['name' => 'store_url', 'value' => 'https://www.uprm.edu/actividadesatleticas/product/gym-membresia/']);

        // A day or two ago, so the notices are already showing.
        Notice::create([
            'text_es' => 'Recuerda traer tu toalla y usar calzado deportivo cerrado en el gimnasio.',
            'text_en' => 'Remember to bring your towel and wear closed athletic shoes in the gym.',
            'shown_from' => now()->subDays(2), 'shown_until' => now()->addWeeks(3),
        ]);
        Notice::create([
            'text_es' => 'La guía de máquinas ya está disponible en la pestaña Gimnasio.',
            'text_en' => 'The machine guide is now available in the Gym tab.',
            'shown_from' => now()->subDay(), 'shown_until' => now()->addWeeks(2),
        ]);

        // The migrations make the rules, towel and footwear topics; the test data fills in their texts. Ubicación is one an Administrator added.
        $topics = [
            ['Reglas', 'Rules',
                'Usa el gimnasio solo en el horario que le corresponde a tu tipo de acceso. Limpia el equipo después de usarlo y devuélvelo a su lugar. No se permiten alimentos en el área de ejercicios.',
                'Use the gym only during the hours for your access type. Wipe equipment after use and return it to its place. No food in the exercise area.'],
            ['Toalla', 'Towel',
                'Trae tu propia toalla y úsala sobre los bancos y las máquinas.',
                'Bring your own towel and use it on benches and machines.'],
            ['Calzado', 'Footwear',
                'Se requiere calzado deportivo cerrado. No se permiten Crocs ni chancletas.',
                'Closed athletic shoes are required. Crocs and flip-flops are not allowed.'],
            ['Ubicación', 'Location',
                'Coliseo Rafael A. Mangual, oficina 209. Departamento de Actividades Atléticas, UPRM.',
                'Rafael A. Mangual Coliseum, office 209. Department of Athletic Activities, UPRM.'],
        ];
        foreach ($topics as $position => [$titleEs, $titleEn, $textEs, $textEn]) {
            FacilityInformation::query()->updateOrCreate(['title_es' => $titleEs], [
                'title_en' => $titleEn, 'text_es' => $textEs, 'text_en' => $textEn, 'position' => $position + 1,
            ]);
        }

        // The semester weekly hours, the same ones the install loads (LoadBaseSchedule::SLOTS), and one closure.
        Artisan::call('schedule:load-base');
        // Never on a weekend: the gym is already closed then.
        $closureDay = today()->addDay();
        while ($closureDay->isWeekend()) {
            $closureDay = $closureDay->addDay();
        }
        ScheduleSlot::factory()->dated()->create([
            'starts_at' => $closureDay->copy()->startOfDay(), 'ends_at' => $closureDay->copy()->endOfDay(),
            'text_es' => 'Cerrado por mantenimiento de las instalaciones.', 'text_en' => 'Closed for facility maintenance.',
        ]);
    }

    /** @return array{AcademicTerm, AcademicTerm, AcademicTerm} the term that contains today, the next one and the one that ended */
    private function terms(): array
    {
        // Shaped like the real semesters: the current one started about 4 months ago and ends in a few weeks.
        $currentEnd = today()->addWeeks(3);
        $current = AcademicTerm::factory()->create([
            'name' => 'Primer semestre 2026-2027',
            'starts_on' => today()->subMonthsNoOverflow(4)->toDateString(),
            'ends_on' => $currentEnd->toDateString(),
        ]);
        $nextStart = $currentEnd->copy()->addMonthNoOverflow();
        $next = AcademicTerm::factory()->create([
            'name' => 'Segundo semestre 2026-2027',
            'starts_on' => $nextStart->toDateString(),
            'ends_on' => $nextStart->copy()->addMonthsNoOverflow(4)->addDays(15)->toDateString(),
        ]);
        $pastEnd = today()->subMonthsNoOverflow(6);
        $past = AcademicTerm::factory()->create([
            'name' => 'Segundo semestre 2025-2026',
            'starts_on' => $pastEnd->copy()->subMonthsNoOverflow(5)->toDateString(),
            'ends_on' => $pastEnd->toDateString(),
        ]);

        return [$current, $next, $past];
    }

    /** @return array{StaffAccount, StaffAccount} one Administrator and one front desk account */
    private function staff(): array
    {
        $admin = StaffAccount::factory()->admin()->create(['name' => 'Carmen Ortiz Rivera', 'email' => 'admin@example.com']);
        $staff = StaffAccount::factory()->create(['name' => 'Luis Maldonado Vélez', 'email' => 'staff@example.com']);
        foreach ([[], [], ['deactivated_at' => now()->subWeeks(3)]] as $extra) {
            StaffAccount::factory()->create([...FakePerson::at($this->staffNames++), ...$extra]);
        }
        // Invited and not yet signed in: the invite link is made in links().
        $this->invited = StaffAccount::factory()->create([...FakePerson::at($this->staffNames++), 'password' => null]);

        return [$admin, $staff];
    }

    /** The two store syncs: the first load of the term and the scheduled one that A-07 shows as the last. */
    private function imports(AcademicTerm $current, AcademicTerm $past): void
    {
        $this->pastImport = Import::factory()->create([
            'file_name' => 'sync_now', 'created_count' => 1, 'created_at' => Carbon::parse($past->starts_on)->addDays(10)->setTime(10, 0),
        ]);
        $this->bulkImport = Import::factory()->create([
            'file_name' => 'sync_now', 'created_count' => 0,
            'created_at' => $this->weekdayAt(Carbon::parse($current->starts_on)->addDays(22), 10, 0),
        ]);
    }

    /** @return list<Authorization> six claimed orders; two more stay unclaimed */
    private function paidMembers(AcademicTerm $term): array
    {
        $groups = ['student', 'student', 'student', 'student', 'employee', 'employee', 'student', 'employee'];

        $fixed = [
            0 => ['authorization_number' => self::CLAIMED_AUTHORIZATION_NUMBER, 'email' => self::CHECK_IN_EMAIL],
            6 => ['authorization_number' => self::FREE_AUTHORIZATION_NUMBERS[0]],
            7 => ['authorization_number' => self::FREE_AUTHORIZATION_NUMBERS[1]],
        ];
        $orders = collect($groups)->map(fn (string $group, int $index) => $this->order($term, ['member_group' => $group, ...$fixed[$index] ?? []]));

        return $orders->take(6)->map(function (ImportedMembership $order) use ($term) {
            $user = $this->userWithWaiver(['email' => $order->email], $order->name, Carbon::parse($order->paid_at)->addHours(2));

            return Authorization::factory()->paid($order)->create(['user_id' => $user->id, 'academic_term_id' => $term->id]);
        })->all();
    }

    /** @return list<Authorization> four claimed roster records with matching accounts; one other claimed, one free, one removed */
    private function athletes(AcademicTerm $term): array
    {
        $records = array_map(fn (int $index) => $this->athlete($index === 0 ? ['student_number' => self::CLAIMED_STUDENT_NUMBER] : []), range(0, 3));
        // On the roster and unclaimed, with a fixed number so registration can be tried by hand.
        $this->athlete(['student_number' => self::FREE_STUDENT_NUMBER]);
        $this->athlete(['removed_at' => now()->subWeeks(2)]);

        $authorizations = array_map(function (RosterRecord $record) use ($term) {
            $user = $this->userWithWaiver(['email' => $record->institutional_email], $record->name, $this->acceptedDuring($term));

            return Authorization::factory()->athlete($record)->create(['user_id' => $user->id, 'academic_term_id' => $term->id]);
        }, $records);

        $claimed = $this->athlete(['student_number' => self::CLAIMED_WITHOUT_ACCOUNT_STUDENT_NUMBER]);
        Authorization::factory()->athlete($claimed)->create([
            'user_id' => $this->userWithWaiver(['email' => 'claimed-athlete-owner@example.com'], FakePerson::at($this->athleteNames++)['name'], $this->acceptedDuring($term))->id,
            'academic_term_id' => $term->id,
        ]);

        return $authorizations;
    }

    private function manualGrant(AcademicTerm $term): Authorization
    {
        $user = $this->userWithWaiver(['email' => 'concedido-manual@example.com'], FakePerson::at($this->members++)['name'], $this->acceptedDuring($term));

        return Authorization::factory()->manual()->create([
            'user_id' => $user->id,
            'academic_term_id' => $term->id,
            'member_group' => 'employee',
            'photo_path' => null,
            'reason' => 'Pago confirmado en la recepción.',
        ]);
    }

    /**
     * The access decision cases of objective 1 that the groups above do not cover (issue #81). Valid paid, valid athlete
     * and the unmatched records (two unclaimed orders, one free roster record, and the browser test user, who matches
     * nothing) already exist. Each denied case below is a User whose Check In must answer check_in_no_authorization.
     */
    private function accessCases(AcademicTerm $current, AcademicTerm $past): void
    {
        // Expired paid: a real order and authorization, but of a term that ended.
        $expired = $this->order($past, [
            'import_id' => $this->pastImport->id,
            'authorization_number' => self::EXPIRED_AUTHORIZATION_NUMBER,
            'email' => 'pago-vencido@example.com',
        ]);
        Authorization::factory()->paid($expired)->create([
            'user_id' => $this->userWithWaiver(['email' => $expired->email], $expired->name, Carbon::parse($expired->paid_at)->addHours(3))->id,
            'academic_term_id' => $past->id,
        ]);

        // Removed athlete: the roster row stays with removed_at and the authorization is revoked (REQ-F-22).
        $removed = $this->athlete(['removed_at' => now()->subWeeks(1), 'institutional_email' => 'atleta-removido@example.com']);
        Authorization::factory()->athlete($removed)->create([
            'user_id' => $this->userWithWaiver(['email' => 'atleta-removido@example.com'], $removed->name, $this->acceptedDuring($current))->id,
            'academic_term_id' => $current->id,
            'status' => 'revoked',
            'reason' => 'removed from roster',
        ]);

        // Missing authorization: an account that finished registration steps but has no authorization at all.
        $this->userWithWaiver(['email' => 'sin-autorizacion@example.com'], FakePerson::at($this->members++)['name'], $this->acceptedDuring($current));
    }

    /**
     * Store sync outcomes (REQ-F-22, REQ-F-28, REQ-F-98, REQ-F-99). A cancelled order revokes its authorization. An order dated
     * outside every term and an order that repeats an Authorization Number are never stored: the sync record lists them
     * as skipped, with only the order reference and the reason (E-149).
     */
    private function storeOrderCases(): void
    {
        $term = AcademicTerm::current();
        // The last sync A-07 shows: it ran this morning, with its counts and the two orders it left out.
        Import::factory()->create([
            'file_name' => 'scheduled',
            'created_count' => 4, 'updated_count' => 1, 'revoked_count' => 2, 'skipped_count' => 2,
            'created_at' => now()->subHours(2),
            'result' => ['skipped' => [
                ['order_reference' => '1031', 'reason' => 'outside_terms'],
                ['order_reference' => '1033', 'reason' => 'outside_terms'],
            ]],
        ]);
        $cancelled = $this->order($term, ['order_status' => 'cancelled', 'email' => 'orden-cancelada@example.com']);
        Authorization::factory()->paid($cancelled)->create([
            'user_id' => $this->userWithWaiver(['email' => $cancelled->email], $cancelled->name, Carbon::parse($cancelled->paid_at)->addHours(2))->id,
            'academic_term_id' => $term->id,
            'status' => 'revoked',
            'reason' => 'order cancelled',
        ]);
    }

    private function links(): void
    {
        $freeRecord = RosterRecord::query()
            ->whereNull('removed_at')
            ->whereNotIn('id', Authorization::query()->whereNotNull('roster_record_id')->select('roster_record_id'))
            ->orderBy('id')
            ->firstOrFail();

        EmailLink::factory()->athleteRegistration()->create(['roster_record_id' => $freeRecord->id, 'expires_at' => now()->addDay()]);
        EmailLink::factory()->athleteLink()->create(['roster_record_id' => $freeRecord->id, 'expires_at' => now()->addDay()]);
        EmailLink::factory()->staffInvite()->create(['staff_account_id' => $this->invited->id, 'expires_at' => now()->addDays(2)]);
    }

    private function signInData(): void
    {
        $session = fn (?int $userId) => [
            'id' => Str::random(40),
            'user_id' => $userId,
            'ip_address' => '192.0.2.1',
            'user_agent' => 'Fake data',
            'payload' => base64_encode(serialize([])),
            'last_activity' => time(),
        ];

        DB::table('sign_in_sessions')->insert([
            $session(User::query()->value('id')),
            $session(null),
        ]);
        DB::table('staff_password_reset_tokens')->insert([
            'email' => 'staff@example.com',
            'token' => Hash::make(Str::random(40)),
            'created_at' => now(),
        ]);
    }

    /**
     * @param  list<Authorization>  $paid
     * @param  list<Authorization>  $athletes
     */
    private function visits(array $paid, array $athletes, Authorization $manual, StaffAccount $admin, StaffAccount $staff): void
    {
        foreach ([...$paid, ...$athletes, $manual] as $index => $authorization) {
            // The last weekday, in the hours open to everyone, checked out by the front desk.
            $this->visit($authorization)
                ->state(['started_at' => $this->weekdayAgo(1)->setTime(12 + $index % 6, $index % 4 * 15)])
                ->checkedOut(45)
                ->create(['checked_out_by_staff_account_id' => $staff->id]);
        }

        // Three people inside right now, only while the gym is open to everyone: nobody is seeded inside at night or on a weekend.
        // The test suite always has them, whatever the hour it runs at.
        if (app()->environment('testing') || ($this->inRegularHours(now()) && $this->inRegularHours(now()->subMinutes(20)))) {
            foreach ([$paid[0], $athletes[0], $manual] as $authorization) {
                $this->visit($authorization)->startedMinutesAgo(20)->create();
            }
        }

        $paperStart = $this->weekdayAgo(2)->setTime(9, 0);
        $this->visit($manual)
            ->state(['started_at' => $paperStart])
            ->checkedOut(45)
            ->create(['entered_by_staff_account_id' => $admin->id]);

        $voidStart = $this->weekdayAgo(3)->setTime(9, 0);
        $this->visit($manual)->create([
            'status' => 'void',
            'started_at' => $voidStart,
            'ends_at' => $voidStart->copy()->addHours(2),
            'ended_at' => $voidStart->copy()->addMinutes(10),
            'entered_by_staff_account_id' => $admin->id,
        ]);

        $expiredStart = $this->weekdayAgo(4)->setTime(9, 0);
        $this->visit($athletes[1])->create([
            'status' => 'expired',
            'started_at' => $expiredStart,
            'ends_at' => $expiredStart->copy()->addHours(2),
            'ended_at' => null,
        ]);

        $earlyStart = $this->weekdayAgo(4)->setTime(12, 0);
        $this->visit($paid[2])
            ->state(['started_at' => $earlyStart])
            ->endedEarly(30)
            ->create();

        // Paper log counts for people without an account (E-132), and a week of daily totals.
        $countDay = $this->weekdayAgo(1);
        foreach ([[8, 12], [14, 9]] as [$hour, $visits]) {
            ManualVisitCount::factory()->create([
                'starts_at' => $countDay->copy()->setTime($hour, 0), 'ends_at' => $countDay->copy()->setTime($hour + 1, 0),
                'visits' => $visits, 'entered_by_staff_account_id' => $staff->id,
            ]);
        }

        foreach (range(1, 9) as $daysAgo) {
            if (! today()->subDays($daysAgo)->isWeekend()) {
                DailyVisitTotal::factory()->create(['day' => today()->subDays($daysAgo)->toDateString()]);
            }
        }
    }

    /** The last weekday that is $days or more days back (Saturday and Sunday move back to Friday), at midnight. */
    private function weekdayAgo(int $days): CarbonInterface
    {
        $day = today()->subDays($days);
        while ($day->isWeekend()) {
            $day = $day->subDay();
        }

        return $day;
    }

    /** Whether the gym is open to everyone at that moment, by the semester weekly hours (Puerto Rico time). */
    private function inRegularHours(CarbonInterface $at): bool
    {
        foreach (LoadBaseSchedule::SLOTS as [$weekday, $type, $start, $end]) {
            if ($type === 'regular_hours' && $weekday === $at->dayOfWeek && $at->format('H:i') >= $start && $at->format('H:i') < $end) {
                return true;
            }
        }

        return false;
    }

    /**
     * Numbered demo people with a current authorization and a photo: socio-001@example.com and up for paid members,
     * atleta-001@example.com and up for athletes. The sign-in emails keep their numbers; the names are Puerto Rican full names.
     *
     * @return array{list<Authorization>, list<Authorization>} members and athletes
     */
    private function crowd(AcademicTerm $term): array
    {
        $members = array_map(function (int $n) use ($term) {
            $number = sprintf('%03d', $n);
            $order = $this->order($term, [
                'member_group' => $n % 4 === 0 ? 'employee' : 'student',
                'email' => "socio-{$number}@example.com", 'authorization_number' => "DEMO{$number}",
            ]);
            $user = $this->userWithWaiver(['email' => $order->email], $order->name, Carbon::parse($order->paid_at)->addMinutes($this->random->getInt(30, 600)));

            return Authorization::factory()->paid($order)->create(['user_id' => $user->id, 'academic_term_id' => $term->id]);
        }, range(1, self::CROWD_MEMBERS));

        $athletes = array_map(function (int $n) use ($term) {
            $number = sprintf('%03d', $n);
            $record = $this->athlete(['institutional_email' => "atleta-{$number}@example.com"]);
            $user = $this->userWithWaiver(['email' => $record->institutional_email], $record->name, $this->acceptedDuring($term));

            return Authorization::factory()->athlete($record)->create(['user_id' => $user->id, 'academic_term_id' => $term->id]);
        }, range(1, self::CROWD_ATHLETES));

        return [$members, $athletes];
    }

    /**
     * Left for the live demo, which two people record with retakes: paid orders and roster athletes nobody has registered
     * with (valid for the current term), and numbers that fail on purpose: an order of the ended term nobody claimed.
     */
    private function freeRegistrations(AcademicTerm $current, AcademicTerm $past): void
    {
        foreach (range(1, self::FREE_ORDERS) as $n) {
            $this->order($current, ['member_group' => $n % 4 === 0 ? 'employee' : 'student']);
        }
        foreach (range(1, self::FREE_ATHLETES) as $ignored) {
            $this->athlete();
        }
        $this->order($past, ['import_id' => $this->pastImport->id]);
    }

    /** A paid order of a term: the next store reference, a random 6-digit Authorization Number and a buyer with a Puerto Rican name. */
    private function order(AcademicTerm $term, array $attributes = []): ImportedMembership
    {
        $person = FakePerson::at($this->members++);
        $paidAt = $this->paidAt($term);

        return ImportedMembership::factory()->create([
            'import_id' => $this->bulkImport->id,
            'academic_term_id' => $term->id,
            'order_reference' => (string) $this->order++,
            'authorization_number' => $this->authorizationNumber(),
            'name' => $person['name'],
            'email' => $person['email'],
            'member_group' => $this->random->getInt(1, 100) <= 25 ? 'employee' : 'student',
            'paid_at' => $paidAt,
            'synced_at' => $paidAt->copy()->addMinutes(15),
            ...$attributes,
        ]);
    }

    /**
     * A roster record with a Puerto Rican name, an institutional email built from it, a random 802 student number and
     * one or, now and then, two of the sports on the list.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function athlete(array $attributes = []): RosterRecord
    {
        $person = FakePerson::at($this->athleteNames++, (string) config('registration.institutional_email_domain'));
        $sports = [$this->sport()];
        if ($this->random->getInt(1, 5) === 1) {
            $sports[] = $this->sport(except: $sports[0]);
        }
        $number = $attributes['student_number'] ?? $this->studentNumber();
        $this->studentNumbers[$number] = true;

        return RosterRecord::factory()->create([
            'name' => $person['name'], 'institutional_email' => $person['email'], 'sports' => $sports,
            ...$attributes, 'student_number' => $number,
        ]);
    }

    private function sport(?string $except = null): string
    {
        $weights = array_diff_key(self::SPORT_WEIGHTS, [$except => 0]);
        $pick = $this->random->getInt(1, array_sum($weights));
        foreach ($weights as $name => $weight) {
            if (($pick -= $weight) <= 0) {
                return $name;
            }
        }

        return array_key_last($weights);
    }

    private function studentNumber(): string
    {
        do {
            $number = '802'.sprintf('%06d', $this->random->getInt(0, 999999));
        } while (isset($this->studentNumbers[$number]));

        return $number;
    }

    private function authorizationNumber(): string
    {
        do {
            $number = (string) $this->random->getInt(100000, 999999);
        } while (isset($this->authorizationNumbers[$number]));
        $this->authorizationNumbers[$number] = true;

        return $number;
    }

    /** Orders come in over the first weeks of the term, on weekdays from 8:00 to 17:00, each after the one before it. */
    private function paidAt(AcademicTerm $term): CarbonInterface
    {
        $at = ($this->paidCursors[$term->id] ?? Carbon::parse($term->starts_on)->setTime(8, 0))->copy()->addMinutes($this->random->getInt(10, 60));
        if ($at->hour >= 17) {
            $at = $at->copy()->addDay()->setTime(8, $this->random->getInt(0, 59));
        }

        return $this->paidCursors[$term->id] = $this->weekdayAt($at, $at->hour, $at->minute);
    }

    /** The day given, or the next weekday when it is a Saturday or Sunday, at that time. */
    private function weekdayAt(CarbonInterface $day, int $hour, int $minute): CarbonInterface
    {
        $day = $day->copy();
        $moved = false;
        while ($day->isWeekend()) {
            $day = $day->addDay();
            $moved = true;
        }

        return $day->setTime($moved ? 8 : $hour, $moved ? $this->random->getInt(0, 59) : $minute);
    }

    /** A moment in the first three weeks of the term, in the hours the office is open. */
    private function acceptedDuring(AcademicTerm $term): CarbonInterface
    {
        return $this->weekdayAt(Carbon::parse($term->starts_on)->addDays($this->random->getInt(0, 20)), $this->random->getInt(8, 16), $this->random->getInt(0, 59));
    }

    /**
     * About 4 weeks of visits before today, and today's until now, so the User statistics have a pattern to show
     * (E-208). They follow the semester hours: members Check In only in regular hours, athletes mostly in their own
     * periods. Busiest early and late in the day, Monday and Wednesday most, Friday least. A fixed random seed gives
     * the same shape each run. Today only the crowd comes, so the people the flow tests use keep their visits as
     * above. A visit of today still going on stays active only if it began in the last 30 minutes: none reaches its
     * 2-hour close while the browser tests run (their CI job stops at 30 minutes), so the count they read stays put.
     *
     * @param  list<Authorization>  $members
     * @param  list<Authorization>  $athletes
     * @param  list<Authorization>  $today  the people who also come today
     */
    private function pastWeeks(array $members, array $athletes, array $today): void
    {
        $todayToo = array_flip(array_map(fn (Authorization $authorization) => $authorization->id, $today));
        $random = new Randomizer(new Mt19937(1211));
        $windows = [];
        foreach (LoadBaseSchedule::SLOTS as [$weekday, $type, $start, $end]) {
            $windows[$weekday][$type][] = [(int) $start, (int) $end];
        }
        // How likely a person comes on each weekday (Sunday is 0), and how often a visit starts at each hour.
        $chance = [1 => 80, 2 => 65, 3 => 80, 4 => 60, 5 => 40];
        $weights = [
            'regular_hours' => [6 => 4, 7 => 6, 8 => 6, 9 => 2, 10 => 1, 11 => 1, 12 => 1, 13 => 1, 14 => 1, 15 => 2, 16 => 5, 17 => 6, 18 => 3],
            'athletes_only' => [6 => 4, 7 => 3, 10 => 3, 11 => 2, 19 => 3, 20 => 1],
        ];
        // The visits seeded above, so a person is never inside twice at once.
        $taken = FacilitySession::query()->where('status', '!=', 'void')->get()->groupBy('user_id');
        $now = now();
        $rows = [];

        // From 31 days back: 29 to 31 days back always hold a weekday, so the first visit is at least 4 whole weeks old even on a Monday.
        foreach (range(31, 0) as $daysAgo) {
            $day = today()->subDays($daysAgo);
            if (! isset($chance[$day->dayOfWeek])) {
                continue;
            }
            foreach ([...$members, ...$athletes] as $authorization) {
                if ($random->getInt(1, 100) > $chance[$day->dayOfWeek] || ($daysAgo === 0 && ! isset($todayToo[$authorization->id]))) {
                    continue;
                }
                $type = $authorization->type === 'athlete' && $random->getInt(1, 100) <= 70 ? 'athletes_only' : 'regular_hours';
                $hours = [];
                foreach ($windows[$day->dayOfWeek][$type] as [$opens, $closes]) {
                    foreach (range($opens, $closes - 1) as $hour) {
                        $hours[] = [$hour, $closes, $weights[$type][$hour]];
                    }
                }
                $pick = $random->getInt(1, array_sum(array_column($hours, 2)));
                [$hour, $closes] = $hours[0];
                foreach ($hours as [$hour, $closes, $weight]) {
                    if (($pick -= $weight) <= 0) {
                        break;
                    }
                }
                $minutes = $random->getInt(9, 15) * 5;
                // Leave before the period ends: members may not stay into athletes-only time, nor anyone past closing.
                $start = min($day->copy()->setTime($hour, $random->getInt(0, 11) * 5), $day->copy()->setTime($closes, 0)->subMinutes($minutes));
                $end = $start->copy()->addMinutes($minutes);
                $overlaps = ($taken[$authorization->user_id] ?? collect())->contains(fn (FacilitySession $visit) => $visit->started_at < $end
                    && min($visit->ended_at ?? $visit->ends_at, $visit->ends_at) > $start);
                $inside = $end > $now;
                if ($overlaps || $start >= $now || ($inside && $start < $now->copy()->subMinutes(30))) {
                    continue;
                }
                $rows[] = [
                    'user_id' => $authorization->user_id,
                    'authorization_id' => $authorization->id,
                    'authorization_type' => $authorization->type,
                    'member_group' => match ($authorization->type) {
                        'paid' => $authorization->importedMembership->member_group,
                        'manual' => $authorization->member_group,
                        'athlete' => null,
                    },
                    // A plain insert does not cast it.
                    'sports' => $authorization->type === 'athlete' ? json_encode(CheckIns::sports($authorization)) : null,
                    // With offsets, since a plain insert would read a bare time as the database's UTC.
                    'started_at' => $start->toIso8601String(),
                    'ends_at' => $start->copy()->addHours(2)->toIso8601String(),
                    'ended_at' => $inside ? null : $end->toIso8601String(),
                    'status' => $inside ? 'active' : 'checked_out',
                    'created_at' => $now->toIso8601String(),
                    'updated_at' => $now->toIso8601String(),
                ];
            }
            // A day at a time, so the rows never pile up in memory (the test suite runs in 128 MB).
            FacilitySession::query()->insert($rows);
            $rows = [];
        }
    }

    /** A visit that copies the type, group and sports of its authorization, like Check In does. */
    private function visit(Authorization $authorization): Factory
    {
        $factory = match ($authorization->type) {
            'paid' => FacilitySession::factory()->paid($authorization->importedMembership->member_group),
            'athlete' => FacilitySession::factory()->athlete(...CheckIns::sports($authorization)),
            'manual' => FacilitySession::factory()->state(['authorization_type' => 'manual', 'member_group' => $authorization->member_group]),
        };

        return $factory->state(['user_id' => $authorization->user_id, 'authorization_id' => $authorization->id]);
    }

    /** A member who paid and then got the money back (A-07 shows the refund), and one whose new photo waits for Staff. @param list<Authorization> $members */
    private function demoCases(array $members): void
    {
        $members[6]->update(['status' => 'revoked', 'reason' => 'order refunded']);
        $members[6]->importedMembership->update(['order_status' => 'refunded']);
        $members[2]->update(['photo_pending_at' => now()->subHours(5), 'new_photo_path' => 'photos/'.Str::uuid().'.jpg']);
    }

    /**
     * Ten days of the office's work, each entry with a subject that exists, in business hours, from the same office computer.
     *
     * @param  list<Authorization>  $members
     */
    private function auditLog(StaffAccount $admin, StaffAccount $staff, Authorization $manual, array $members): void
    {
        $term = AcademicTerm::current();
        [$first, $second] = Notice::query()->orderBy('id')->get()->all();
        $closure = ScheduleSlot::query()->where('type', 'closure')->firstOrFail();
        $athletes = RosterRecord::query()->whereNull('removed_at')
            ->whereNotIn('id', Authorization::query()->whereNotNull('roster_record_id')->select('roster_record_id'))
            ->orderByDesc('id')->take(2)->get();
        $day = fn (int $daysAgo, int $hour) => $this->weekdayAgo($daysAgo)->setTime($hour, ($daysAgo * 17 + $hour * 7) % 60);
        $noticeValues = fn (Notice $notice) => [
            'text_es' => $notice->text_es, 'text_en' => $notice->text_en,
            'shown_from' => $notice->shown_from->toDateString(), 'shown_until' => $notice->shown_until->subDay()->toDateString(),
        ];

        // [days ago, hour, who, action, subject, before, after, reason]
        $entries = [
            [9, 9, $admin, 'term.update', $term, ['ends_on' => $term->ends_on->copy()->subWeek()->toDateString()], ['ends_on' => $term->ends_on->toDateString()], null],
            [8, 10, $admin, 'staff.invite', $this->invited, null, $this->invited->only('name', 'role'), null],
            [7, 11, $admin, 'schedule.create', $closure, null, [
                'type' => 'closure', 'weekday' => null, 'start_time' => null, 'end_time' => null,
                'starts_at' => $closure->starts_at->toISOString(), 'ends_at' => $closure->ends_at->toISOString(),
            ], null],
            [6, 9, $admin, 'notice.create', $first, null, $noticeValues($first), null],
            [5, 14, $admin, 'notice.create', $second, null, $noticeValues($second), null],
            [4, 10, $admin, 'roster.add', $athletes[0], null, RosterFields::values($athletes[0]), null],
            [4, 15, $admin, 'roster.add', $athletes[1], null, RosterFields::values($athletes[1]), null],
            [3, 13, $admin, 'authorization.grant', $manual, null, [
                'user_id' => $manual->user_id, 'term' => $term->name, 'member_group' => 'employee', 'status' => 'active',
            ], 'Pago confirmado en la oficina.'],
            [2, 11, $staff, 'photo.approve', $members[1], null, null, null],
            [1, 16, $staff, 'photo.pending', $members[2], null, null, null],
            [1, 9, $admin, 'authorization.revoke', $members[6], ['status' => 'active'], ['status' => 'revoked', 'reason' => 'order refunded'], 'Reembolso hecho en la tienda.'],
        ];
        foreach ($entries as [$daysAgo, $hour, $who, $action, $subject, $before, $after, $reason]) {
            AuditLogEntry::query()->create([
                'staff_account_id' => $who->id, 'occurred_at' => $day($daysAgo, $hour),
                'ip_address' => '10.20.30.15',
                'user_agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
                'action' => $action, 'subject_table' => $subject->getTable(), 'subject_id' => $subject->getKey(),
                'before_values' => $before, 'after_values' => $after, 'reason' => $reason,
            ]);
        }
    }

    /**
     * The name shown in the app is the waiver's full name, so it always belongs to the same person as the email.
     *
     * @param  array<string, mixed>  $attributes
     */
    private function userWithWaiver(array $attributes = [], ?string $name = null, ?CarbonInterface $acceptedAt = null): User
    {
        $user = User::factory()->create($attributes);
        WaiverAcceptance::factory()->create(array_filter([
            'user_id' => $user->id, 'email' => $user->email, 'full_name' => $name, 'signature_name' => $name,
            'emergency_contact_name' => FakePerson::nameAt($this->contacts++),
            'waiver_version' => config('registration.waiver.version'),
            'accepted_at' => $acceptedAt,
        ]));

        return $user;
    }

    private function browserTestUser(): User
    {
        return User::factory()->create([
            'email' => env('E2E_USER_EMAIL', 'user@example.com'),
            'password' => Hash::make(env('E2E_USER_PASSWORD', 'test-user-password-129')),
            'locale' => 'es',
        ]);
    }
}

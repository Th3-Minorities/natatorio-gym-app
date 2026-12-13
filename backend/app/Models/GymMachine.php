<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/** A machine on the machine guide (#201): an exercise from the set, shown as its animation and name. */
#[Fillable(['exercise_id', 'name', 'position'])]
class GymMachine extends Model
{
    use SavesDatesInAppTimezone;
}

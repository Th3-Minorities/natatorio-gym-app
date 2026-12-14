<?php

namespace App\Models;

use App\Models\Concerns\SavesDatesInAppTimezone;
use Database\Factories\FacilityInformationFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

#[Fillable(['title_es', 'title_en', 'text_es', 'text_en', 'position'])]
class FacilityInformation extends Model
{
    /** @use HasFactory<FacilityInformationFactory> */
    use HasFactory, SavesDatesInAppTimezone;

    protected $table = 'facility_information';
}

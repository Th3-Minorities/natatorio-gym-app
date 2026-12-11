<?php

namespace App\Http\Controllers;

use App\Services\Occupancy;
use Illuminate\Http\JsonResponse;

class OccupancyController extends Controller
{
    /** gym: open, athletes_only or closed, by the same schedule Check In uses, for the S-01 chip (#26). */
    public function __invoke(Occupancy $occupancy): JsonResponse
    {
        return response()->json($occupancy->now());
    }
}

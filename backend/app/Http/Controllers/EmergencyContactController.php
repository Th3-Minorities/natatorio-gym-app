<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\WaiverAcceptance;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** U-04: the signed-in User reads and edits their own emergency contact; Staff read the same row (REQ-F-60, E-79). */
class EmergencyContactController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return $this->contact($this->waiver($request));
    }

    public function update(Request $request): JsonResponse
    {
        $input = $request->validate(WaiverAcceptance::CONTACT_RULES);
        $waiver = $this->waiver($request);
        $waiver->update($input);

        return $this->contact($waiver);
    }

    private function waiver(Request $request): WaiverAcceptance
    {
        return WaiverAcceptance::query()->where('user_id', $request->user('web')->id)->first()
            ?? throw new ApiException('not_found', 404);
    }

    private function contact(WaiverAcceptance $waiver): JsonResponse
    {
        return response()->json($waiver->only(array_keys(WaiverAcceptance::CONTACT_RULES)));
    }
}

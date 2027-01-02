Feature: Keeping music out of my VODs

  @core @78/music-off-past-broadcasts @obs/vod-music-obs-back @obs/vod-another-profile
  Scenario Outline: One switch sets OBS up, and puts it back as it was
    Given OBS has the profile "Main" open
    And OBS's output mode is "<mode>"
    And Track 2 is on for "ShowSteward Music" in OBS
    And viewers can hear "Tidewater" at 45
    When I turn on "Exclude music from VODs"
    Then Twitch VOD Track is on in OBS
    And Track 2 is off for "ShowSteward Music" in OBS
    And viewers can hear "Tidewater" at 45
    And I am told "Music is kept out of your VODs."
    When I open the profile "Friday" in OBS
    Then Twitch VOD Track is on in OBS
    When I open the profile "Main" in OBS
    And I turn off "Exclude music from VODs"
    Then OBS's settings are as they were
    And Track 2 is on for "ShowSteward Music" in OBS
    And I am told "Music is no longer kept out of your VODs."
    When I open the profile "Friday" in OBS
    Then Twitch VOD Track is off in OBS

    Examples:
      | mode     |
      | Simple   |
      | Advanced |

  @core @obs/vod-switched-off-in-obs @obs/vod-not-twitch
  Scenario: What I change in OBS stays so until I press the button
    Given "Exclude music from VODs" is on
    When I turn off Twitch VOD Track in OBS
    Then Twitch VOD Track is off in OBS
    When I press "Switch it on"
    Then Twitch VOD Track is on in OBS
    When I set OBS to stream to "YouTube"
    Then music isn't kept out of my VODs
    When I set OBS to stream to "Twitch"
    Then music is kept out of my VODs

  @core @obs/vod-music-back-on-track
  Scenario: Music I put back on the VOD's track stays there until I press the button
    Given "Exclude music from VODs" is on
    When I turn on Track 2 for "ShowSteward Music" in OBS
    And 1 minute passes
    Then Track 2 is on for "ShowSteward Music" in OBS
    When I press "Keep music off Track 2"
    Then Track 2 is off for "ShowSteward Music" in OBS
    And its other tracks are as they were

  @core @obs/vod-names-what-is-missing @obs/vod-put-source-in
  Scenario: Something else would be missing from my VODs
    Given Track 2 is off for "Mic/Aux" in OBS
    When I turn on "Exclude music from VODs"
    Then my VODs go without "Mic/Aux"
    And Track 2 is off for "Mic/Aux" in OBS
    When I press "Put it in VODs"
    Then Track 2 is on for "Mic/Aux" in OBS
    And my VODs don't go without "Mic/Aux"

  @core @obs/vod-while-live
  Scenario: Switching it on while I am live
    Given I am live
    When I turn on "Exclude music from VODs"
    Then I am told "Music is kept out of your VODs. It starts with your next stream."

  @core @obs/vod-same-track
  Scenario: My stream and my VOD use the same track
    Given OBS sends Track 2 to both my stream and my VODs
    When I turn on "Exclude music from VODs"
    Then "Exclude music from VODs" is off
    And nothing changes in OBS
    And I am told "In OBS, your stream and your VOD use the same audio track. Choose another VOD track in OBS (Settings, Output, Streaming), then try again."

  @screen @obs/vod-how-it-is
  Scenario: The page says whether it works
    Given "Exclude music from VODs" is on
    When I open the Audio routing page
    Then the page says "Music is kept out of your VODs"
    And the page has no "Switch it on"
    And the page has no "Keep music off Track 2"
    When I turn off Twitch VOD Track in OBS
    And I go to another page and come back
    Then the page says "Twitch VOD Track is off in OBS"
    And I can press "Switch it on"

  @screen @obs/vod-music-is-back
  Scenario: The page says when the music is back in my VODs, and when I don't stream to Twitch
    Given "Exclude music from VODs" is on
    And I am on the Audio routing page
    When I turn on Track 2 for "ShowSteward Music" in OBS
    And I go to another page and come back
    Then the page says "Music goes to Track 2"
    And I can press "Keep music off Track 2"
    When I turn off Track 2 for "ShowSteward Music" in OBS
    And I set OBS to stream to "YouTube"
    And I go to another page and come back
    Then the page says "OBS isn't set to stream to Twitch"
    And the page has no "Switch it on"
    And the page has no "Keep music off Track 2"

  @by-hand @to-build @78/real-obs-past-broadcast
  Scenario Outline: A real VOD on Twitch
    Given I switched on "Exclude music from VODs" without restarting my own OBS
    When I stream to Twitch with music playing and Enhanced Broadcasting <on or off>
    Then viewers hear the music live
    And the past broadcast on Twitch has none

    Examples:
      | on or off |
      | off       |
      | on        |

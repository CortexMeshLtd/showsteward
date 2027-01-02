Feature: Taking V1's set-up out again

  @core @9i/v1-take-out-keeps-changes @setup/v1-kept-says-why @setup/v1-video-i-still-use
  Scenario: Everything goes but what I changed or still use
    Given the theme "Marquee" is on stream
    And V1's pages are in 4 scenes in OBS
    And it is "18 December 2026 19:00"
    When I bring everything across from Intermission V1
    Then all 4 scenes show ShowSteward's widgets where V1's pages were
    When I press "Switch to Intermission"
    And I make the command "!mine", with:
      | what      | is         |
      | Animation | Party (V1) |
    And it is "21 December 2026 19:00"
    And I change the command "!dance" to have:
      | what     | is |
      | Cooldown | 90 |
    Then what stays if I take it all out is:
      | what       | why                                                                                   |
      | !dance     | you gave it a longer wait on 21 December. Delete it in Commands if you don't want it. |
      | Party (V1) | still used by !mine, so it stays. Delete it in Animations if you don't want it.       |
    When I take it all out again
    Then what is here is:
      | what    | name   | is                 |
      | command | !dance | with its video     |
      | command | !mine  | plays "Party (V1)" |
    And no layout from V1 is here
    And the theme "Marquee" is on stream

  @core @9i/own-pick-keeps-theme
  Scenario: I made the theme my own
    Given I brought everything across from Intermission V1
    And I have the animation "Party"
    When I choose the animation "Party" for "Raid" in the theme "Intermission"
    Then what stays if I take it all out is:
      | what                   | why                                                                                 |
      | the theme Intermission | you changed it since it came in. Delete it in Look › Themes if you don't want it.   |
      | Intermission · Follow | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Subscriber | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Resub | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Gift | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Cheer | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Donation | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Reward | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Hype Train | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Catch-up | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Milestone | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
      | Intermission · Big win | still used by the theme Intermission, so it stays. Delete it in Animations if you don't want it. |
    When I take it all out again
    Then "Raid" plays the animation "Party" in the theme "Intermission"

  @screen @setup/v1-take-out-lists-everything
  Scenario: I see the whole list before I say yes
    Given V1's pages are in 4 scenes in OBS
    And I brought everything across from Intermission V1
    And it is "21 December 2026 19:00"
    And I changed the command "!dance" to have:
      | what     | is |
      | Cooldown | 90 |
    And I am on the Backups and moving page
    When I press "See what came across" on "Last time"
    And I press "Hide these 11 in OBS"
    And I press "Take it all out again"
    Then it says it takes out:
      | what           |
      | Commands       |
      | Videos         |
      | Timed messages |
      | Theme          |
      | Layouts        |
      | In OBS         |
    And the page says:
      | words                                             |
      | Changed since, so kept                            |
      | !dance: you gave it a longer wait on 21 December. |
      | A backup is taken first, as when it came in.      |
    And the keyboard is on "Cancel"

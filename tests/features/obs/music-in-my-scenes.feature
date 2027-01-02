Feature: ShowSteward Music in my scenes

  Background:
    Given OBS has the scenes:
      | scene      | sources           |
      | Live Scene | ShowSteward Music |
      | BRB        | ShowSteward Music |
    And ShowSteward watches the folder "D:\Music\Stream music"

  @core @obs/music-removed-on-purpose @obs/music-put-back-as-it-was
  Scenario: Taking the music out of OBS, and putting it back just as I had it
    Given the source "ShowSteward Music" has in OBS:
      | what    | is     |
      | Volume  | −12 dB |
      | Track 2 | off    |
    When I press "Remove from OBS"
    And I answer "Remove"
    Then the source "ShowSteward Music" is in none of my scenes
    And I am warned of nothing
    When I press "Put it back in OBS"
    Then the source "ShowSteward Music" is in every scene
    And the source "ShowSteward Music" has in OBS:
      | what    | is     |
      | Volume  | −12 dB |
      | Track 2 | off    |

  @core @78/taken-out-put-back @46/missing-source-repair @obs/music-tested-in-obs @obs/setup-test-alert-plays
  Scenario Outline: The music went missing from one scene, and is tried once it is back
    Given my overlay is open in OBS
    And the source "ShowSteward Music" has in OBS:
      | what   | is     |
      | Volume | −12 dB |
    When I delete the source "ShowSteward Music" from the scene "BRB" in OBS
    And I press "<button>"
    Then the source "ShowSteward Music" is in the scene "BRB"
    And the source "ShowSteward Music" has in OBS:
      | what   | is     |
      | Volume | −12 dB |
    And nothing else changes in OBS
    When I press "Test"
    Then a test sound plays through "ShowSteward Music" in OBS
    When I send a test follow
    Then the test follow alert plays

    Examples:
      | button             |
      | Put it back        |
      | Repair the sources |

  @core @78/new-scene-asked @obs/new-scene-gets-music @obs/new-scene-stays-quiet
  Scenario: Each new scene is asked about once
    When I add the scene "Q&A" in OBS
    Then I am asked 'New scene "Q&A": add your music to it?'
    And the source "ShowSteward Music" isn't in the scene "Q&A"
    When I answer "Add"
    Then the source "ShowSteward Music" is in the scene "Q&A"
    When I add the scene "Raid" in OBS
    Then I am asked 'New scene "Raid": add your music to it?'
    When I answer "Not in this scene"
    Then the source "ShowSteward Music" isn't in the scene "Raid"
    When ShowSteward restarts
    Then I am not asked anything

  @screen @obs/new-scene-question @obs/missing-music-explained @obs/music-back-in-place @obs/music-test-said
  Scenario: The dashboard asks about a new scene, and puts missing music back
    Given the source "ShowSteward Music" has in OBS:
      | what   | is     |
      | Volume | −12 dB |
    And the dashboard is open
    When I add the scene "Raid" in OBS
    Then the page says:
      | words                                                      |
      | New scene "Raid": add your music to it?                    |
      | Music is only heard in scenes that have ShowSteward Music. |
    And I can press:
      | button            |
      | Add               |
      | Not in this scene |
    When I delete the source "ShowSteward Music" from the scene "BRB" in OBS
    Then the page says '"ShowSteward Music" is missing from the scene "BRB"'
    When I press "Put it back"
    Then I am asked 'ShowSteward Music is missing from the scene "BRB"'
    And the page says "Nothing else in your scenes is moved or changed."
    When I answer "Put it back"
    Then the page says "Back in place"
    And "ShowSteward Music" says "−12 dB"
    When I press "Test"
    Then I am told "Test sound playing · watch the OBS mixer"

Feature: ShowSteward's widgets where V1's pages were in OBS

  @core @setup/v1-scene-differences-said @setup/same-places-one-layout @setup/scene-left-out @setup/v1-goes-in-the-default-layouts @setup/hide-v1-in-obs @setup/v1-take-out-in-obs
  Scenario: V1's pages become layouts, and OBS is as it was once I take them out
    Given the game "Minecraft" is on stream, with layouts of its own
    And V1's pages in OBS are:
      | scene         | places                                                                  | note                          |
      | Gameplay      | events at the top, commands along the bottom, chat on the left          | chat sits under my webcam     |
      | Gameplay 2    | events at the top, commands along the bottom, chat on the left          |                               |
      | Be right back | chat on the right, music along the bottom                               | the commands page isn't there |
      | Ending        | commands along the bottom, chat on the right, music at the top          |                               |
    When ShowSteward reads where V1's pages were
    Then the check says "The overlay goes on top of the scene, so chat will sit over it." for "Gameplay"
    And the check says "No commands page here, so commands don't show in this scene, as in V1." for "Be right back"
    When I bring everything across from Intermission V1, with:
      | name   | choice       |
      | Ending | Leave it out |
    Then ShowSteward's layouts and sources in OBS are:
      | scene         | layout             | source             |
      | Gameplay      | one shared by both | one shared by both |
      | Gameplay 2    | one shared by both | one shared by both |
      | Be right back | one of its own     | one of its own     |
      | Ending        | none               | none               |
    And the scene "Ending" is as I left it
    And V1's layouts are in my default layouts
    And the layouts for "Minecraft" are as I left them
    When I press "Hide these 11 in OBS"
    Then all 11 of V1's sources are hidden in OBS, and none is deleted
    And I am not reminded of "V1's sources still show in OBS"
    When I take it all out again
    Then all 11 of V1's sources show in OBS
    And ShowSteward has no source in OBS

  @core @setup/v1-places-left-for-later @setup/place-v1-later @setup/v1-take-out-with-obs-closed
  Scenario: I place V1's pages later, and take them out with OBS closed
    Given V1's pages are in 4 scenes in OBS
    And OBS is closed
    When I bring everything across from Intermission V1, with:
      | name                    | choice      |
      | Where V1's pages were   | Do it later |
    Then everything from Intermission V1 is here
    And no layout is made
    And I am reminded of "V1's pages aren't placed yet"
    When OBS opens
    And I place V1's pages in all 4 scenes
    Then all 4 scenes show ShowSteward's widgets where V1's pages were
    And I am not reminded of "V1's pages aren't placed yet"
    When I press "Hide these 11 in OBS"
    And OBS closes
    And I take it all out again
    And OBS opens
    Then all 11 of V1's sources show in OBS
    And ShowSteward has no source in OBS

  @core @setup/take-out-waits-its-turn
  Scenario: Taking it out waits its turn
    Given V1's pages are being placed in OBS
    When I take it all out again
    Then I am told "Something is still coming across. Wait for it to finish, then try again."
    And everything from Intermission V1 is here

  @screen @9i/v1-with-obs-closed @setup/not-placed-yet-on-the-last-page @setup/v1-places-reminder @9i/v1-places-in-obs @setup/placed-later-shows-only-that
  Scenario: OBS is closed, so I place V1's pages later
    Given V1's pages are in 4 scenes in OBS
    And OBS is closed
    When I come to "Where V1's pages were" for Intermission V1
    Then the page says "OBS isn't connected"
    And "Connect OBS now" is chosen
    When I press "Do it later"
    And I press "Bring it all across"
    Then "Layouts" says "Not placed yet"
    And the page has no "Hide these"
    When I open the Backups and moving page
    Then the page says "V1's pages aren't placed yet"
    When OBS opens
    And I press "Place them"
    Then the page says:
      | words                                                     |
      | OBS is connected                                          |
      | Gameplay and Gameplay 2                                   |
      | New layout: Gameplay                                      |
      | This layout's source goes in on top.                      |
    And each set of scenes shows where each of V1's pages sat, and what it becomes
    When I press "Place them"
    Then the page says "V1's pages are placed"
    And the page has only the layouts and V1's sources

  @by-hand @to-build @9i/real-v1-and-obs
  Scenario: It looks right in my own OBS
    Given my own V1 set-up came across with my real OBS open
    When I go through my scenes in OBS
    Then the alerts, the chat and what is playing sit where V1's pages were in each scene
    When I say "!party" in chat
    Then its video plays along the bottom, as in V1

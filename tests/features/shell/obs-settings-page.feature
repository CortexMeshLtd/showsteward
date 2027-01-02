Feature: The settings on the OBS page

  @screen @2c/obs-page-settings @shell/sources-on-the-obs-page
  Scenario: What the page has, from the connection to ShowSteward's sources
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    | Breaks |
      | Ending | Main   |
    When I open the OBS page
    Then the page says, in this order:
      | what                              |
      | Connected to OBS 33.0.3           |
      | Where OBS is                      |
      | Address and port                  |
      | Password                          |
      | Connect when ShowSteward starts   |
      | If OBS can't be reached           |
      | ShowSteward's sources in OBS      |
    And I can't press "Another PC", as "Not possible: the overlay is only served to this PC, so OBS on another PC could not show it."
    And the list "ShowSteward's sources in OBS" has:
      | source                      | scenes         | address    | buttons |
      | ShowSteward Overlay: Main   | Gaming, Ending | /overlay/1 | Copy    |
      | ShowSteward Overlay: Breaks | BRB            | /overlay/2 | Copy    |
    When I press "Repair"
    Then I am told "Nothing to change. ShowSteward's source was already in place."

  @screen @shell/where-the-password-came-from
  Scenario Outline: The password is "<says>"
    Given OBS's password is "<password>"
    When I open the OBS page
    Then "Password" says "<says>"

    Examples:
      | password                                 | says                 |
      | read from OBS's settings by ShowSteward  | Automatic            |
      | not asked for                            | None needed          |
      | typed into ShowSteward by me             | Typed in ShowSteward |

  @core @shell/another-obs-port
  Scenario: OBS uses another port
    Given OBS is open on port 4460
    When ShowSteward tries to connect
    Then OBS isn't connected
    When I set "Port" to "4460"
    Then OBS is connected
    When ShowSteward restarts
    Then OBS is connected

  @core @shell/repair-a-source @shell/show-hidden-source @shell/put-back-and-alert-plays
  Scenario: Repairing ShowSteward's source, showing it once it is hidden, and putting it back once it is deleted
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
    And the scene on air is "Gaming"
    When I change the source "ShowSteward Overlay: Main" in OBS to have:
      | what    | is                       |
      | Size    | 640 by 360               |
      | Address | http://localhost:1/other |
    And I press "Repair"
    Then the source "ShowSteward Overlay: Main" has in OBS:
      | what    | is                 |
      | Size    | the whole picture  |
      | Address | the layout's own   |
    When the source "ShowSteward Overlay: Main" is hidden in the scene "Gaming"
    And I press "Show it" on "Main"
    Then the source "ShowSteward Overlay: Main" isn't hidden in the scene "Gaming"
    And Diagnostics says:
      | check          | how it is |
      | overlay in OBS | passes    |
    When I delete the source "ShowSteward Overlay: Main" from the scene "Gaming" in OBS
    And 1 second passes
    Then ShowSteward warns about the scene "Gaming", as "taken out"
    When I press "Put it back" on "Main"
    And I send a test follow
    Then the source "ShowSteward Overlay: Main" is in the scene "Gaming"
    And viewers see "New follower"

  @screen @2c/source-deleted-put-back @shell/hidden-source-is-said
  Scenario: The overlay was hidden or deleted in OBS, and where I am told
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
    And the scene on air is "Gaming"
    When the source "ShowSteward Overlay: Main" is hidden in the scene "Gaming"
    And I open the dashboard
    And I press "Details" on "OBS"
    Then the OBS panel says "Overlay (Main) is hidden in this scene. Click the eye beside it in OBS to show it."
    When I open the OBS page
    Then the page says "Hidden in Gaming"
    And I can press "Show it"
    When I delete the source "ShowSteward Overlay: Main" from the scene "Gaming" in OBS
    And I open the dashboard
    Then the dashboard says 'No overlay in "Gaming", the scene on air'
    When I press "Put it back"
    Then the page says '"Put it back" adds the same source to Gaming, on top and the size of your canvas. Nothing else in the scene is moved.'
    And nothing changes in OBS
    When I press the key "Esc"
    And I open the Studio
    Then the menu says "1" beside "OBS"

  @by-hand @to-build @shell/repair-in-real-obs
  Scenario: Repairing it in my real OBS
    Given I made the "ShowSteward Overlay: Main" source smaller in OBS
    When I press "Repair" on the OBS page
    Then it fills the whole picture again

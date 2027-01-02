Feature: Updates on the General page

  @screen @32b/update-pause-and-restart @shell/pause-and-resume-download
  Scenario: An update, from looking for it to downloading it
    Given ShowSteward has not looked for an update yet
    When I open the General page
    Then "Updates" says "Not checked yet"
    And "Updates" has the buttons:
      | button    |
      | Check now |
    When I press "Check now"
    And ShowSteward finds no update
    Then "Updates" says "ShowSteward is up to date"
    And "Updates" has the buttons:
      | button    |
      | Check now |
    When the update "2.0.4" is "downloading"
    Then "Updates" says "Downloading version 2.0.4"
    And "Updates" has the buttons:
      | button     |
      | Pause      |
      | What's new |
    When I press "Pause"
    Then "Updates" says "Download paused: version 2.0.4"
    And "Updates" has the buttons:
      | button     |
      | Resume     |
      | What's new |
    When I press "Resume"
    Then "Updates" says "Downloading version 2.0.4"

  @screen @shell/restart-asks-on-general
  Scenario: Restarting for an update is asked about first
    Given the update "2.0.4" is "ready"
    When I open the General page
    Then "Updates" says "Update ready: 2.0.4"
    And "Updates" has the buttons:
      | button             |
      | Restart and update |
      | When I next quit   |
      | What's new         |
    When I press "Restart and update"
    Then I am asked "Restart and update to 2.0.4?"
    When I answer "Cancel"
    Then "Updates" says "Update ready: 2.0.4"
    And the update "2.0.4" is "ready"
    When I press "Restart and update"
    And I answer "Restart and update"
    Then the update "2.0.4" is "installed"

  @screen @shell/no-restart-on-general-while-live
  Scenario: The General page offers no restart while I am live
    Given the update "2.0.4" is "ready"
    And I am live
    When I open the General page
    Then "Updates" says "ShowSteward never restarts while you are live"
    And "Updates" has the buttons:
      | button     |
      | What's new |
    When my stream ends
    And I press "When I next quit"
    Then "Updates" says "It installs when you next quit ShowSteward."
    When my stream starts
    Then "Updates" says "ShowSteward never restarts while you are live"
    And "Updates" has the buttons:
      | button     |
      | What's new |

  # Decided by the window process (apps/desktop/src/updates/controller.ts), not the Core: run it with a stand-in updater and a pretend clock.
  @core @shell/installs-only-when-chosen
  Scenario Outline: An update installs on quitting only when I chose that
    Given the update "2.0.4" is "ready"
    And I chose "<choice>" for the update
    And <live>
    When I close ShowSteward
    Then the update "2.0.4" is "<then>"
    And ShowSteward doesn't start again by itself

    Examples:
      | choice           | live          | then      |
      | nothing          | I am not live | ready     |
      | When I next quit | I am not live | installed |
      | When I next quit | I am live     | ready     |

  # Decided by the window process (apps/desktop/src/updates/controller.ts), not the Core: run it with a stand-in updater and a pretend clock.
  @core @shell/live-stops-an-update
  Scenario: Going live while it asks stops the update
    Given the update "2.0.4" is "ready"
    And I have changed the rule "Tea time" and not saved it
    And my overlay is open in OBS
    When I press "Restart and update"
    And I answer "Restart and update"
    Then I am asked "Save your changes to Tea time?"
    When my stream starts
    And I answer "Don't save"
    Then ShowSteward is still open
    And the update "2.0.4" is "ready"
    When Kettle_Kat follows me
    Then Kettle_Kat's follow alert plays

  @by-hand @to-build @shell/real-update-each-way
  Scenario Outline: A real update installs as I chose
    Given ShowSteward is installed, with a real newer version, 2.0.4, ready
    When <what I do>
    Then the update "2.0.4" is "<then>"
    And ShowSteward <starts> again by itself

    Examples:
      | what I do                                                    | then      | starts        |
      | I close ShowSteward                                          | ready     | doesn't start |
      | I press "When I next quit" and close ShowSteward             | installed | doesn't start |
      | I press "Restart and update" and answer "Restart and update" | installed | starts        |

  @screen @shell/update-that-went-wrong
  Scenario Outline: An update that goes wrong leaves ShowSteward as it was
    Given ShowSteward is version "2.0.3"
    When the update goes wrong, as "<why>"
    And I open the General page
    Then "Updates" says "<words>"
    And "Updates" says "<what next>"
    And "Updates" has the buttons:
      | button    |
      | Check now |

    Examples:
      | why                                  | words                         | what next                                                                                                                     |
      | the update server can't be reached   | The update check did not work | ShowSteward could not reach the update server. It tries again when you next open a window.                                    |
      | the download breaks off              | The update did not download   | ShowSteward tries again when you next open a window.                                                                          |
      | the file isn't signed by ShowSteward | The update was refused        | The file on the update server isn't the genuine new version, so it won't be installed. ShowSteward is still on version 2.0.3. |
      | the installer can't start            | The update was not installed  | ShowSteward is still on version 2.0.3 and running as before.                                                                  |

  # Decided by the window process (apps/desktop/src/updates/controller.ts), not the Core: run it with a stand-in updater and a pretend clock.
  @core @shell/looks-for-updates-by-itself
  Scenario Outline: ShowSteward looks for updates by itself
    Given "Check for updates automatically" is <switch>
    And ShowSteward looked for an update <ago> ago, and "<found>"
    When <what happens>
    Then ShowSteward "<looks>" for an update

    Examples:
      | switch | ago      | found          | what happens         | looks        |
      | on     | 4 hours  | found none     | I open the dashboard | looks        |
      | on     | 3 hours  | found none     | I open the dashboard | doesn't look |
      | on     | 1 minute | it didn't work | I open the dashboard | looks        |
      | on     | 1 hour   | found none     | 23 hours pass        | looks        |
      | off    | 24 hours | found none     | I open the dashboard | doesn't look |

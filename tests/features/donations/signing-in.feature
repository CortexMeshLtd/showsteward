Feature: Signing in to a donation service

  @core @80/patreon-sign-in
  Scenario Outline: I sign in once, in my browser, and stay signed in
    Given <service> can be connected in this version
    When I start signing in to <service>
    And I press "Allow" on <service>'s website
    Then my browser says "You're signed in to <service>"
    And <service> is connected
    When ShowSteward restarts
    Then <service> is connected
    When Kettle_Kat pays £10.00 on <service> for "<what>"
    Then 1 alert plays

    Examples:
      | service    | what             |
      | Patreon    | a new membership |
      | Streamlabs | a donation       |

  @core @81/sign-in-refused @donations/tiltify-sign-in-fails
  Scenario Outline: A sign-in that isn't finished connects nothing
    Given <service> can be connected in this version
    When I start signing in to <service>
    And <what happens>
    Then I am told "<words>"
    And <service> isn't connected

    Examples:
      | service    | what happens                                                | words                                                                                                                                                                                         |
      | Tiltify    | I press "Cancel" on Tiltify's website                       | The sign-in was stopped on Tiltify. Try again if you want to connect it.                                                                                                                      |
      | Tiltify    | 10 minutes pass                                             | The Tiltify sign-in wasn't finished in time. Try again.                                                                                                                                       |
      | Tiltify    | Tiltify refuses, as "That code isn't right"                 | Tiltify didn't accept that sign-in. Try again.                                                                                                                                                |
      | Patreon    | I press "Cancel" on Patreon's website                       | The sign-in was stopped on Patreon. Try again if you want to connect it.                                                                                                                      |
      | Fourthwall | 10 minutes pass                                             | The Fourthwall sign-in wasn't finished in time. Try again.                                                                                                                                    |
      | Streamlabs | I press "Cancel" on Streamlabs's website                     | Until Streamlabs approves ShowSteward, it lets only a few accounts sign in, so it may refuse yours.                                                                                           |
      | Streamlabs | Streamlabs refuses, as "That account isn't on the list yet" | Streamlabs didn't let that account in. Until Streamlabs approves ShowSteward, only a few accounts can sign in. Check which account your browser is signed in to on Streamlabs, then try again. |

  @core @donations/streamlabs-refused-in-browser
  Scenario: My browser says that I am not signed in
    Given Streamlabs isn't connected
    When I start signing in to Streamlabs
    And I press "Cancel" on Streamlabs's website
    Then my browser says "You're not signed in to Streamlabs"

  @core @donations/signed-in-again
  Scenario Outline: The service ends the sign-in, and signing in again carries on where I was
    Given <service> is connected
    And my <service> settings are:
      | setting   | is    |
      | <setting> | £2.00 |
    When <service> ends ShowSteward's sign-in
    And Rookwood donates £3.00 on <service>
    Then no alert plays
    When I sign in to <service> again
    Then <service> is connected
    And my <service> settings are:
      | setting   | is    |
      | <setting> | £2.00 |
    When Kettle_Kat donates £7.50 on <service>
    Then Kettle_Kat's donation alert plays with "£7.50"

    Examples:
      | service    | setting                               |
      | Streamlabs | Smallest donation that plays an alert |
      | Fourthwall | Smallest amount that plays an alert   |

  @core @donations/tiltify-signed-in-again
  Scenario: Signing in to Tiltify again keeps my campaign, and plays what was donated meanwhile
    Given I follow "Cats in hats" on Tiltify
    When Tiltify ends ShowSteward's sign-in
    And Kettle_Kat donates £5.00 on Tiltify
    Then no alert plays
    When I sign in to Tiltify again
    Then I follow "Cats in hats" on Tiltify
    And Kettle_Kat's donation alert plays with "£5.00"

  @core @donations/secrets-stay-here @donations/token-kept-out-of-files
  Scenario Outline: What signs me in is kept only in my computer's secure store, until I disconnect
    Given <service> is connected
    When I save a "set-up file"
    And I save a "support bundle"
    Then "<secret>" is in my computer's secure store
    And "<secret>" is in none of ShowSteward's files
    When I disconnect <service>
    And Kettle_Kat donates £5.00 on <service>
    Then "<secret>" isn't in my computer's secure store
    And no alert plays

    Examples:
      | service        | secret                |
      | StreamElements | my JWT                |
      | Streamlabs     | my Streamlabs sign-in |
      | Tiltify        | my Tiltify sign-in    |
      | Fourthwall     | my Fourthwall sign-in |
      | Ko-fi          | my Ko-fi link         |

  @core @donations/throne-link-stays-here
  Scenario Outline: My <service> link is kept there too, and nowhere else
    Given <service> is connected
    When I save a "set-up file"
    And I save a "support bundle"
    Then "my <service> link" is in my computer's secure store
    And "my <service> link" is in none of ShowSteward's files
    When I disconnect <service>
    Then "my <service> link" isn't in my computer's secure store

    Examples:
      | service         |
      | Throne          |
      | Buy Me a Coffee |

  @core @80/disconnect-removes-webhooks
  Scenario Outline: Disconnecting leaves nothing of ShowSteward's behind
    Given <service> is connected
    And I have the rule "Thanks"
    When I disconnect <service>
    Then <service> isn't connected
    And the donation alert is on
    And the rule "Thanks" is as I left it
    And nothing of ShowSteward's is left on <service>
    And the relay holds nothing for <service>

    Examples:
      | service    |
      | Patreon    |
      | Fourthwall |

  @core @donations/addresses-thrown-away
  Scenario Outline: A supporter's own address is thrown away
    Given <service> is connected
    And <service> sends these with every payment:
      | words     |
      | <address> |
    When Kettle_Kat pays £5.00 on <service> for "<what>"
    And I save a "support bundle"
    Then Kettle_Kat is in <service>'s recent events
    And "<address>" is in none of ShowSteward's files

    Examples:
      | service        | what                 | address          |
      | StreamElements | a donation           | kat@example.com  |
      | Patreon        | a new membership     | kat@example.com  |
      | Patreon        | a new membership     | 1 Harbour Street |
      | Fourthwall     | 1 thing from my shop | kat@example.com  |
      | Fourthwall     | 1 thing from my shop | 1 Harbour Street |

  @by-hand @80/real-services @to-build
  Scenario Outline: The real <service>
    Given I am signed in to the real <service> in ShowSteward
    When <somebody pays>
    Then its alert plays
    When I disconnect <service> in ShowSteward
    Then ShowSteward is gone from my <service> settings

    Examples:
      | service    | somebody pays                   |
      | Patreon    | somebody pledges to my campaign |
      | Fourthwall | somebody donates on my shop     |

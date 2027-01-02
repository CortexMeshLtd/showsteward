Feature: Trust my Home Assistant's own certificate

  @core @70/own-certificate-trusted
  Scenario: I sign in only once I have trusted the certificate I was shown
    Given Home Assistant's own certificate is "AB:12"
    When I connect to "https://ha.local:8123"
    Then I am shown the certificate "AB:12"
    When I press "Don't trust it"
    Then Home Assistant isn't connected
    And my sign-in isn't sent to "https://ha.local:8123"
    When I connect to "https://ha.local:8123"
    And I press "Trust this certificate"
    And I press "Sign in with Home Assistant"
    And I sign in to Home Assistant as "Sam"
    Then Home Assistant is connected as "Sam"
    When I disconnect Home Assistant
    And I connect to "https://ha.local:8123"
    Then I am shown the certificate "AB:12"
    And Home Assistant isn't connected

  @core @lights/certificate-swapped-while-shown
  Scenario: A certificate that changes or ends while I look at it isn't trusted
    Given Home Assistant's own certificate is "AB:12"
    When I connect to "https://ha.local:8123"
    And Home Assistant's own certificate is "CD:34"
    And I press "Trust this certificate"
    Then I am told "The certificate at ha.local:8123 changed after it was shown to you, so it wasn't trusted. Check this one."
    And I am shown the certificate "CD:34"
    And my sign-in isn't sent to "https://ha.local:8123"
    When Home Assistant's own certificate ends
    And I press "Trust this certificate"
    Then I am told "The certificate of ha.local:8123 has ended, so ShowSteward can't trust it. Make Home Assistant a new one, then try again."
    And my sign-in isn't sent to "https://ha.local:8123"

  @core @lights/certificate-changed
  Scenario: Steps stop when the certificate changes, until I trust the new one
    Given my Home Assistant's address is "https://ha.local:8123"
    And Home Assistant's own certificate is "AB:12"
    And I pressed "Trust this certificate"
    And Home Assistant is connected as "Sam"
    And I have the rule "Pink office", with:
      | step           | does         |
      | Home Assistant | Office, pink |
    When Home Assistant's own certificate is "CD:34"
    And the rule "Pink office" runs
    Then my sign-in isn't sent to "https://ha.local:8123"
    And Activity says "Something answered at Home Assistant's address with another certificate than the one you trusted, so this step was skipped"
    When I press "Look at the certificate"
    Then I am shown the certificate "CD:34"
    When I press "Trust this certificate"
    And the rule "Pink office" runs
    Then the lights in "Office" are "pink"
    And Home Assistant is connected as "Sam"

  @screen @lights/certificate-card
  Scenario Outline: The page says "<title>"
    Given Home Assistant's own certificate is "AB:12"
    And Integrations has Home Assistant as "<state>"
    When I open the Home Assistant page
    And I look at the certificate of "https://ha.local:8123"
    Then the page says:
      | words                     |
      | <title>                   |
      | Its fingerprint (SHA-256) |
      | AB:12                     |
    And I can press:
      | button                 |
      | Trust this certificate |
      | Don't trust it         |
    When I press "Trust this certificate"
    Then the page says "<after>"

    Examples:
      | state                       | title                                                   | after                                                            |
      | Not connected               | This PC doesn't trust this Home Assistant's certificate | Sign in with Home Assistant                                      |
      | Its certificate has changed | Home Assistant's certificate has changed                | Home Assistant's certificate is trusted. You're still signed in. |

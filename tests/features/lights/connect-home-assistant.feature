Feature: Connect my Home Assistant

  @core @68/home-assistant-signed-in @70/sign-in-waiting-and-done
  Scenario: My Home Assistant is found, and I sign in on its own page
    Given my home network has:
      | what           | name | address              | version   |
      | Home Assistant | Home | http://ha.local:8123 | 2026.12.1 |
    When I look for my Home Assistant
    Then ShowSteward finds:
      | name | address              | version   |
      | Home | http://ha.local:8123 | 2026.12.1 |
    When I connect to "http://ha.local:8123"
    And I press "Sign in with Home Assistant"
    Then "Home Assistant's own sign-in page" opens in my browser
    And ShowSteward waits for me to sign in to Home Assistant
    When I sign in to Home Assistant as "Sam"
    Then my browser says "You're signed in to Home Assistant"
    And Home Assistant is connected as "Sam"
    And "My Home Assistant sign-in" is in my computer's secure store
    And "My Home Assistant sign-in" is in none of ShowSteward's files

  @core @lights/open-sign-in-again
  Scenario: A sign-in page I have left behind connects nothing
    Given ShowSteward waits for me to sign in to Home Assistant
    When I press "Open the page again"
    And I sign in to Home Assistant on the page that opened first
    Then Home Assistant isn't connected
    And ShowSteward waits for me to sign in to Home Assistant
    When 10 minutes pass
    Then I am told "The sign-in took longer than 10 minutes. Try again, and finish it in your browser."
    When I press "Sign in with Home Assistant"
    And I press "Stop waiting"
    And I sign in to Home Assistant as "Sam"
    Then Home Assistant isn't connected

  @core @lights/home-assistant-address-refused @lights/certificate-never-offered
  Scenario Outline: "Next" finds out what is wrong with <address>, and nothing is signed in to
    Given my home network has:
      | what                                       | address              |
      | Router                                     | http://192.168.1.1   |
      | Home Assistant whose certificate has ended | https://192.168.1.30 |
    And "https://myhome.example.com" has a certificate of its own making
    When I connect to "<address>"
    Then I am told "<words>"
    And nothing opens in my browser
    And I am shown no certificate

    Examples:
      | address                        | words                                                                                                                                                                                                      |
      | http://192.168.1.99:8123       | Nothing answered at http://192.168.1.99:8123. Check the address, and that Home Assistant is running.                                                                                                       |
      | http://192.168.1.1             | http://192.168.1.1 answered, but it isn't a Home Assistant address.                                                                                                                                        |
      | http://myhome.example.com:8123 | http://myhome.example.com:8123 isn't on your home network, and over the internet ShowSteward signs in only with https. Type its https address, or your Home Assistant Cloud address.                       |
      | https://192.168.1.30           | The certificate of 192.168.1.30 has ended, going by this PC's clock, so ShowSteward sent nothing. Check this PC's date and time. If they are right, make Home Assistant a new certificate, then try again. |
      | https://myhome.example.com     | This PC doesn't trust the certificate of myhome.example.com, so ShowSteward didn't sign in there. Use your Home Assistant Cloud address, or an address with a certificate this PC trusts.                  |

  @core @lights/home-assistant-too-old
  Scenario: A Home Assistant that is too old can't be signed in to
    Given my home network has:
      | what           | name | address              | version   |
      | Home Assistant | Home | http://ha.local:8123 | 2026.10.0 |
    When I connect to "http://ha.local:8123"
    And I press "Sign in with Home Assistant"
    Then I am told "This Home Assistant is version 2026.10.0. Signing in needs 2026.10.1 or newer, so update Home Assistant first."
    And nothing opens in my browser

  @core @70/address-changed
  Scenario Outline: A new address is used only once I have signed in there, for <whose>
    Given Home Assistant is connected as "Sam"
    And my Home Assistant's address is "https://ha.local:8123"
    And "https://new.example.com" is "<whose>"
    When Home Assistant can't be reached
    And I connect to "http://myhome.example.com:8123"
    Then I am told "http://myhome.example.com:8123 isn't on your home network, and over the internet ShowSteward signs in only with https. Type its https address, or your Home Assistant Cloud address."
    And my Home Assistant's address is "https://ha.local:8123"
    When I connect to "https://new.example.com"
    Then my sign-in isn't sent to "https://new.example.com"
    When I press "Keep the one I have"
    Then my Home Assistant's address is "https://ha.local:8123"
    When I connect to "https://new.example.com"
    And I press "Sign in with Home Assistant"
    And I sign in to Home Assistant as "Sam"
    Then my Home Assistant's address is "https://new.example.com"

    Examples:
      | whose                   |
      | the same Home Assistant |
      | another Home Assistant  |

  @screen @lights/waiting-for-sign-in
  Scenario: The page takes me from a plain address to signed in
    Given my home network has:
      | what           | name | address              | version   |
      | Home Assistant | Home | http://ha.local:8123 | 2026.12.1 |
    And it is "22 December 2026 20:00"
    When I open the Home Assistant page
    And 3 seconds pass
    Then the list "Found on your home network" has:
      | name | where                                            |
      | Home | http://ha.local:8123 · 2026.12.1 · not encrypted |
    When I press "Use this one"
    Then "Home Assistant's address" has the words "http://ha.local:8123"
    And the page says "This address isn't encrypted (http), so use it only on your home network."
    When I press "Next"
    Then the page says "ShowSteward never sees your password."
    And the page has nothing to type in
    When I press "Sign in with Home Assistant"
    Then the page says "Waiting for you to sign in, in your browser…"
    And I can press:
      | button              |
      | Open the page again |
      | Stop waiting        |
    When I sign in to Home Assistant as "Sam"
    Then I am told "Connected to Home Assistant"
    And these say:
      | what                          | says                      |
      | Signed in with Home Assistant | As Sam, since 22 December |

  @screen @lights/new-address-said
  Scenario: The page says why I have to sign in again
    Given Integrations has Home Assistant as "Not answering"
    And "https://new.example.com" is "another Home Assistant"
    And I am on the Home Assistant page
    When I press "Change the address"
    And I type "https://new.example.com" in "Home Assistant's address"
    And I press "Next"
    Then the page says "This is a new address, so sign in again. ShowSteward keeps using the one before until you do."
    And I can press "Keep the one I have"

  @by-hand @68/real-home-assistant @to-build
  Scenario: My real Home Assistant does what a rule says
    Given I found my real Home Assistant with "Use this one" and signed in on its own page
    And a rule changes my lights, turns on a scene, runs a script and an action, and puts the lights back
    When I press "Test this rule"
    Then each happens in my home
    And the lights end as they were before
